import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from '../domain/ids';
import { isDemoDataSeeded, seedDemoData } from './demoData';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-demo-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

describe('seedDemoData', () => {
  it('populates catalogue, members, loan history, and a stocktake on a fresh database', async () => {
    await seedDemoData(db, undefined, { totalTitles: 25, totalMembers: 20, days: 5 });

    const biblioCount = await db.biblios.count();
    const itemCount = await db.items.count();
    const memberCount = await db.members.count();
    const loanEventCount = await db.loanEvents.count();
    const stocktakeCount = await db.stocktakes.count();
    const staffCount = await db.staff.count();

    expect(biblioCount).toBe(25);
    expect(itemCount).toBeGreaterThanOrEqual(25);
    expect(memberCount).toBe(20);
    expect(loanEventCount).toBeGreaterThan(0);
    expect(stocktakeCount).toBe(1);
    expect(staffCount).toBe(1);
    expect(await isDemoDataSeeded(db)).toBe(true);
  });

  it('produces some books without an ISBN and assigns them an internal code', async () => {
    await seedDemoData(db, undefined, { totalTitles: 40, totalMembers: 20, days: 2 });
    const biblios = await db.biblios.toArray();
    const withoutIsbn = biblios.filter((b) => !b.isbn);
    expect(withoutIsbn.length).toBeGreaterThan(0);
    expect(withoutIsbn.every((b) => !!b.internalCode)).toBe(true);
  });

  it('produces both Tamil and English titled books', async () => {
    await seedDemoData(db, undefined, { totalTitles: 60, totalMembers: 20, days: 2 });
    const biblios = await db.biblios.toArray();
    expect(biblios.some((b) => !!b.titleTa)).toBe(true);
    expect(biblios.some((b) => !!b.titleEn)).toBe(true);
  });

  it('results in a mix of active and returned loans, so there is something to lend/return/remind about', async () => {
    await seedDemoData(db, undefined, { totalTitles: 30, totalMembers: 20, days: 10 });
    const loans = await db.loans.toArray();
    expect(loans.some((l) => l.status === 'active')).toBe(true);
    expect(loans.some((l) => l.status === 'returned')).toBe(true);
  });

  it('is deterministic for a given seed', async () => {
    const dbA = createTestDb(`test-demo-seedA-${newId()}`);
    const dbB = createTestDb(`test-demo-seedB-${newId()}`);
    await dbA.open();
    await dbB.open();
    await seedDemoData(dbA, undefined, { totalTitles: 15, totalMembers: 10, days: 2, seed: 42 });
    await seedDemoData(dbB, undefined, { totalTitles: 15, totalMembers: 10, days: 2, seed: 42 });
    // Record ids are random UUIDs, so insertion order (and hence toArray() order,
    // which Dexie returns sorted by primary key) isn't itself deterministic —
    // compare the generated *content* as a set instead.
    const titlesA = (await dbA.biblios.toArray()).map((b) => b.titleEn ?? b.titleTa).sort();
    const titlesB = (await dbB.biblios.toArray()).map((b) => b.titleEn ?? b.titleTa).sort();
    expect(titlesA).toEqual(titlesB);
    dbA.close();
    dbB.close();
  });
});
