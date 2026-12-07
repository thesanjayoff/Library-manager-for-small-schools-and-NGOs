import type { DatabaseSync } from 'node:sqlite';
import { ENTITY_TYPES, type EntityType } from './db.ts';
import { allLoanEvents, conflictsSince, insertLoanEventIfNew, loanEventsSince, recordsSince, upsertConflict, upsertWithMerge } from './store.ts';
import { detectConcurrentCheckoutConflicts } from '../../app/src/domain/sync.ts';
import type { LoanEvent } from '../../app/src/db/types.ts';
import type { Syncable } from '../../app/src/domain/sync.ts';

export interface SyncRequestBody {
  deviceId: string;
  since: number;
  push?: Partial<Record<EntityType, Syncable[]>> & { loanEvents?: LoanEvent[] };
}

export interface SyncResponseBody {
  serverTime: number;
  pull: Partial<Record<EntityType, Syncable[]>> & { loanEvents: LoanEvent[]; conflicts: ReturnType<typeof conflictsSince> };
}

/**
 * Core of the sync server: accept each device's offline changes, merge them
 * field-by-field into the shared store, re-scan for concurrent-checkout
 * conflicts across *all* devices' events, then hand back everything newer
 * than the device's last sync point.
 */
export function handleSync(db: DatabaseSync, body: SyncRequestBody): SyncResponseBody {
  const now = Date.now();

  for (const entityType of ENTITY_TYPES) {
    const incomingRecords = body.push?.[entityType] ?? [];
    for (const record of incomingRecords) {
      upsertWithMerge(db, entityType, record);
    }
  }

  for (const event of body.push?.loanEvents ?? []) {
    insertLoanEventIfNew(db, event);
  }

  // Conflict detection runs over the full merged timeline so a conflict
  // between two devices that have never synced with each other directly is
  // still caught the moment both have synced with the server.
  const allEvents = allLoanEvents(db);
  const conflicts = detectConcurrentCheckoutConflicts(allEvents);
  for (const c of conflicts) {
    upsertConflict(db, { id: `${c.itemId}:${c.firstLoanId}:${c.secondLoanId}`, ...c }, now);
  }

  const pull: SyncResponseBody['pull'] = {
    loanEvents: loanEventsSince(db, body.since),
    conflicts: conflictsSince(db, body.since),
  };
  for (const entityType of ENTITY_TYPES) {
    pull[entityType] = recordsSince(db, entityType, body.since);
  }

  return { serverTime: now, pull };
}
