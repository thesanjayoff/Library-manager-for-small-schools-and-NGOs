import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * The sync server's store. One generic "records" table holds every
 * last-writer-wins entity type (biblios/items/members/reservations/fines/
 * classSets) as a JSON blob keyed by (entityType, id); loan events are
 * append-only in their own table; sync_conflicts holds concurrent-checkout
 * conflicts the server has detected, for every client to see on next pull.
 *
 * Uses Node's built-in `node:sqlite` so there is nothing to compile or
 * install — a non-technical volunteer just runs `node src/index.ts`.
 */
export function openDb(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS records (
      entity_type TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (entity_type, id)
    );
    CREATE INDEX IF NOT EXISTS idx_records_type_updated ON records(entity_type, updated_at);

    CREATE TABLE IF NOT EXISTS loan_events (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      ts INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_loan_events_ts ON loan_events(ts);

    CREATE TABLE IF NOT EXISTS sync_conflicts (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      detected_at INTEGER NOT NULL,
      server_seen_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sync_conflicts_seen ON sync_conflicts(server_seen_at);
  `);
  return db;
}

export type EntityType = 'biblios' | 'items' | 'members' | 'reservations' | 'fines' | 'classSets';
export const ENTITY_TYPES: EntityType[] = ['biblios', 'items', 'members', 'reservations', 'fines', 'classSets'];
