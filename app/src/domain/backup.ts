import type { NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { recordAudit } from './audit';

const BACKUP_TABLES = [
  'biblios',
  'items',
  'members',
  'loanEvents',
  'loans',
  'reservations',
  'bookRequests',
  'classSets',
  'fines',
  'metadataCache',
  'staff',
  'auditLog',
  'changeLog',
  'stocktakes',
  'stocktakeScans',
  'settings',
] as const;

export interface BackupBundle {
  version: 1;
  exportedAt: number;
  appName: string;
  tables: Record<string, unknown[]>;
}

/** A full local export: every table, as plain JSON, suitable for `noolagam-backup.json`. */
export async function exportBackup(db: NoolagamDB, appName: string, now = Date.now()): Promise<BackupBundle> {
  const tables: Record<string, unknown[]> = {};
  for (const table of BACKUP_TABLES) {
    tables[table] = await (db as unknown as Record<string, { toArray: () => Promise<unknown[]> }>)[table].toArray();
  }
  return { version: 1, exportedAt: now, appName, tables };
}

export interface RestoreResult {
  tablesRestored: string[];
  recordCounts: Record<string, number>;
}

/**
 * Restores a backup bundle, replacing current data table-by-table inside a
 * single transaction so a failure partway through cannot leave a half-restored
 * database. Assets (cover image blobs) are not included — they are re-fetched
 * or re-photographed, since they're a cache, not primary data.
 */
export async function restoreBackup(db: NoolagamDB, bundle: BackupBundle, actorStaffId?: string): Promise<RestoreResult> {
  if (bundle.version !== 1) throw new Error(`Unsupported backup version: ${bundle.version}`);
  const tablesRestored: string[] = [];
  const recordCounts: Record<string, number> = {};
  const tableRefs = BACKUP_TABLES.map((t) => (db as unknown as Record<string, unknown>)[t]) as never[];

  await db.transaction('rw', tableRefs, async () => {
    for (const table of BACKUP_TABLES) {
      const rows = bundle.tables[table];
      if (!rows) continue;
      const tableRef = (db as unknown as Record<string, { clear: () => Promise<void>; bulkAdd: (rows: unknown[]) => Promise<unknown> }>)[table];
      await tableRef.clear();
      if (rows.length) await tableRef.bulkAdd(rows);
      tablesRestored.push(table);
      recordCounts[table] = rows.length;
    }
  });

  await recordAudit(db, { action: 'restore_backup', actorStaffId, details: JSON.stringify(recordCounts) });
  return { tablesRestored, recordCounts };
}

export function backupSizeBytes(bundle: BackupBundle): number {
  return new TextEncoder().encode(JSON.stringify(bundle)).length;
}

export async function recordAutoBackup(db: NoolagamDB, bundle: BackupBundle, type: 'auto' | 'manual', now = Date.now()): Promise<void> {
  const recordCounts: Record<string, number> = {};
  for (const [table, rows] of Object.entries(bundle.tables)) recordCounts[table] = rows.length;
  await db.backupLog.add({ id: newId(), ts: now, type, sizeBytes: backupSizeBytes(bundle), recordCounts });
}

/** True if the most recent backup (of any type) is older than `maxAgeDays`, to drive a "back up now" warning. */
export async function isBackupOverdue(db: NoolagamDB, maxAgeDays: number, now = Date.now()): Promise<boolean> {
  const latest = await db.backupLog.orderBy('ts').last();
  if (!latest) return true;
  return now - latest.ts > maxAgeDays * 24 * 60 * 60 * 1000;
}
