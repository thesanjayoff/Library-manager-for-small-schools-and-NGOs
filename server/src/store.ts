import type { DatabaseSync } from 'node:sqlite';
import type { EntityType } from './db.ts';
import type { LoanEvent } from '../../app/src/db/types.ts';
import { mergeRecords, type Syncable } from '../../app/src/domain/sync.ts';

export function getRecord(db: DatabaseSync, entityType: EntityType, id: string): Syncable | undefined {
  const row = db.prepare('SELECT data FROM records WHERE entity_type = ? AND id = ?').get(entityType, id) as { data: string } | undefined;
  return row ? JSON.parse(row.data) : undefined;
}

export function putRecord(db: DatabaseSync, entityType: EntityType, record: Syncable): void {
  db.prepare('INSERT OR REPLACE INTO records (entity_type, id, data, updated_at) VALUES (?, ?, ?, ?)').run(
    entityType,
    record.id,
    JSON.stringify(record),
    record.updatedAt,
  );
}

/** Merges one incoming record into the store using the same field-level LWW rule the client uses. */
export function upsertWithMerge(db: DatabaseSync, entityType: EntityType, incoming: Syncable): { merged: Syncable; conflictFields: string[] } {
  const existing = getRecord(db, entityType, incoming.id);
  if (!existing) {
    putRecord(db, entityType, incoming);
    return { merged: incoming, conflictFields: [] };
  }
  const { merged, conflictFields } = mergeRecords(existing, incoming);
  putRecord(db, entityType, merged);
  return { merged, conflictFields };
}

export function recordsSince(db: DatabaseSync, entityType: EntityType, since: number): Syncable[] {
  const rows = db.prepare('SELECT data FROM records WHERE entity_type = ? AND updated_at > ?').all(entityType, since) as Array<{ data: string }>;
  return rows.map((r) => JSON.parse(r.data));
}

export function insertLoanEventIfNew(db: DatabaseSync, event: LoanEvent): void {
  db.prepare('INSERT OR IGNORE INTO loan_events (id, data, ts) VALUES (?, ?, ?)').run(event.id, JSON.stringify(event), event.ts);
}

export function allLoanEvents(db: DatabaseSync): LoanEvent[] {
  const rows = db.prepare('SELECT data FROM loan_events').all() as Array<{ data: string }>;
  return rows.map((r) => JSON.parse(r.data));
}

export function loanEventsSince(db: DatabaseSync, since: number): LoanEvent[] {
  const rows = db.prepare('SELECT data FROM loan_events WHERE ts > ?').all(since) as Array<{ data: string }>;
  return rows.map((r) => JSON.parse(r.data));
}

export interface StoredConflict {
  id: string;
  itemId: string;
  firstLoanId: string;
  secondLoanId: string;
  detectedAt: number;
}

/**
 * `detectedAt` (on the stored conflict payload) is the triggering loan
 * event's own timestamp — meaningful to show a librarian ("this double
 * checkout happened around..."), but USELESS as a sync cursor: an event is
 * always created locally well before it's ever pushed, so it is almost
 * always older than any client's `since` (which tracks sync times, not
 * event times). Filtering pulls by `detectedAt` meant a device other than
 * the one whose push triggered detection would essentially never receive
 * the conflict on a later sync. `serverSeenAt` — this server's own
 * Date.now() at the moment it recorded the conflict — is the correct cursor
 * basis, since it's always newer than every client's prior `since`.
 */
export function upsertConflict(db: DatabaseSync, conflict: StoredConflict, serverSeenAt: number): void {
  db.prepare('INSERT OR IGNORE INTO sync_conflicts (id, data, detected_at, server_seen_at) VALUES (?, ?, ?, ?)').run(
    conflict.id,
    JSON.stringify(conflict),
    conflict.detectedAt,
    serverSeenAt,
  );
}

export function conflictsSince(db: DatabaseSync, since: number): StoredConflict[] {
  const rows = db.prepare('SELECT data FROM sync_conflicts WHERE server_seen_at > ?').all(since) as Array<{ data: string }>;
  return rows.map((r) => JSON.parse(r.data));
}
