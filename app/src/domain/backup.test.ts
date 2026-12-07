import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { createBiblio } from './catalogue';
import { createMember } from './members';
import { exportBackup, isBackupOverdue, recordAutoBackup, restoreBackup } from './backup';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-backup-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

describe('export / restore backup', () => {
  it('round-trips the catalogue and members through a backup bundle', async () => {
    await createBiblio(db, { titleEn: 'Backed Up Book', authors: [], language: 'en', subjects: [], genreTags: [] });
    await createMember(db, { name: 'Backed Up Member', barcode: 'BB1', memberType: 'student', status: 'active', consentReadingHistory: false, joinedAt: Date.now() });

    const bundle = await exportBackup(db, 'Noolagam');
    expect(bundle.tables.biblios).toHaveLength(1);
    expect(bundle.tables.members).toHaveLength(1);

    // simulate data loss, then restore
    await db.biblios.clear();
    await db.members.clear();
    expect(await db.biblios.count()).toBe(0);

    const result = await restoreBackup(db, bundle);
    expect(result.recordCounts.biblios).toBe(1);
    expect(await db.biblios.count()).toBe(1);
    expect(await db.members.count()).toBe(1);
  });

  it('refuses an unsupported backup version', async () => {
    const bundle = await exportBackup(db, 'Noolagam');
    // @ts-expect-error intentionally malformed for the test
    bundle.version = 2;
    await expect(restoreBackup(db, bundle)).rejects.toThrow();
  });

  it('restore replaces existing rows rather than appending duplicates', async () => {
    await createBiblio(db, { titleEn: 'Original', authors: [], language: 'en', subjects: [], genreTags: [] });
    const bundle = await exportBackup(db, 'Noolagam');
    await createBiblio(db, { titleEn: 'Added after backup', authors: [], language: 'en', subjects: [], genreTags: [] });
    expect(await db.biblios.count()).toBe(2);

    await restoreBackup(db, bundle);
    expect(await db.biblios.count()).toBe(1);
  });
});

describe('isBackupOverdue', () => {
  it('is overdue when no backup has ever been made', async () => {
    expect(await isBackupOverdue(db, 7)).toBe(true);
  });

  it('is not overdue right after a backup', async () => {
    const bundle = await exportBackup(db, 'Noolagam');
    await recordAutoBackup(db, bundle, 'manual');
    expect(await isBackupOverdue(db, 7)).toBe(false);
  });

  it('becomes overdue again once the max age has passed', async () => {
    const bundle = await exportBackup(db, 'Noolagam');
    const old = Date.now() - 10 * 24 * 60 * 60 * 1000;
    await recordAutoBackup(db, bundle, 'manual', old);
    expect(await isBackupOverdue(db, 7)).toBe(true);
  });
});
