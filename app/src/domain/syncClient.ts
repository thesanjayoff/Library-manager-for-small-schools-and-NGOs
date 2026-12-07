import type { EntityTable } from 'dexie';
import type { NoolagamDB } from '../db/schema';
import type { BiblioRecord, Item, Member, LoanEvent } from '../db/types';
import { getDeviceId } from './ids';
import { rebuildLoansProjection } from './lending';
import { mergeRecords, type Syncable } from './sync';
import { getSettings, saveSettings } from './settings';

export class SyncError extends Error {}

interface RemoteConflict {
  id?: string;
  itemId: string;
  firstLoanId: string;
  secondLoanId: string;
  detectedAt: number;
}

interface SyncResponseBody {
  serverTime: number;
  pull: {
    biblios?: BiblioRecord[];
    items?: Item[];
    members?: Member[];
    loanEvents: LoanEvent[];
    conflicts: RemoteConflict[];
  };
}

export interface SyncSummary {
  pushed: { biblios: number; items: number; members: number; loanEvents: number };
  pulled: { biblios: number; items: number; members: number; loanEvents: number; conflicts: number };
  serverTime: number;
}

/** Minimal shape `pullEntity` needs — sidesteps Dexie's key-type generics, which don't resolve cleanly for a table whose row type is only known via a generic `T`. */
interface SimpleKeyedTable<T> {
  get(id: string): Promise<T | undefined>;
  put(item: T): Promise<unknown>;
}

/** Pulls remote rows for one LWW-merged table, field-merging each against the local copy. */
async function pullEntity<T extends Syncable>(table: EntityTable<T, 'id'>, remoteRows: T[] | undefined): Promise<number> {
  if (!remoteRows?.length) return 0;
  const simpleTable = table as unknown as SimpleKeyedTable<T>;
  for (const remote of remoteRows) {
    const local = await simpleTable.get(remote.id);
    const toSave = local ? mergeRecords(local, remote).merged : remote;
    await simpleTable.put(toSave);
  }
  return remoteRows.length;
}

/**
 * Pushes this device's changes since the last sync, pulls everything newer
 * from the server, merges catalogue/member records field-by-field, replays
 * any new loan events into the local `loans` projection, and records any
 * concurrent-checkout conflicts the server found for a librarian to resolve.
 */
export async function runSync(db: NoolagamDB): Promise<SyncSummary> {
  const settings = await getSettings(db);
  if (!settings.syncServerUrl) throw new SyncError('No sync server configured. Add one in Settings first.');
  const since = settings.lastSyncedAt ?? 0;
  const deviceId = getDeviceId();

  const [biblios, items, members, loanEvents] = await Promise.all([
    db.biblios.where('updatedAt').above(since).toArray(),
    db.items.where('updatedAt').above(since).toArray(),
    db.members.where('updatedAt').above(since).toArray(),
    db.loanEvents.where('ts').above(since).toArray(),
  ]);

  let response: Response;
  try {
    response = await fetch(`${settings.syncServerUrl.replace(/\/$/, '')}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(settings.syncKey ? { 'X-Noolagam-Key': settings.syncKey } : {}) },
      body: JSON.stringify({ deviceId, since, push: { biblios, items, members, loanEvents } }),
    });
  } catch {
    throw new SyncError('Could not reach the sync server. Check the URL and your connection.');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new SyncError(body.error ?? `Sync server returned HTTP ${response.status}.`);
  }
  const result = (await response.json()) as SyncResponseBody;

  const pulledBiblios = await pullEntity(db.biblios, result.pull.biblios);
  const pulledItems = await pullEntity(db.items, result.pull.items);
  const pulledMembers = await pullEntity(db.members, result.pull.members);

  const remoteEvents = result.pull.loanEvents ?? [];
  if (remoteEvents.length) {
    await db.loanEvents.bulkPut(remoteEvents);
    await rebuildLoansProjection(db);
  }

  for (const conflict of result.pull.conflicts ?? []) {
    await db.syncConflicts.put({
      id: conflict.id ?? `${conflict.itemId}:${conflict.firstLoanId}:${conflict.secondLoanId}`,
      entityType: 'loan',
      entityId: conflict.itemId,
      localValue: conflict.firstLoanId,
      remoteValue: conflict.secondLoanId,
      detectedAt: conflict.detectedAt,
    });
  }

  await saveSettings(db, { lastSyncedAt: result.serverTime });

  return {
    pushed: { biblios: biblios.length, items: items.length, members: members.length, loanEvents: loanEvents.length },
    pulled: { biblios: pulledBiblios, items: pulledItems, members: pulledMembers, loanEvents: remoteEvents.length, conflicts: result.pull.conflicts?.length ?? 0 },
    serverTime: result.serverTime,
  };
}
