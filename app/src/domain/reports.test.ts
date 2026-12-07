import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { createBiblio } from './catalogue';
import { createMember } from './members';
import { checkout, returnItem } from './lending';
import { acquisitionStats, buildAnnualReport, donorReport, mostPopularTitles, neverBorrowedItems, overdueCountsByClass } from './reports';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-reports-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

async function addItem(biblioId: string, barcode: string, overrides: Record<string, unknown> = {}) {
  const item = { id: newId(), biblioId, barcode, acquisitionSource: 'purchase' as const, status: 'available' as const, itemType: 'standard' as const, createdAt: Date.now(), updatedAt: Date.now(), ...overrides };
  await db.items.add(item);
  return item;
}

describe('mostPopularTitles', () => {
  it('ranks titles by number of checkouts', async () => {
    const popular = await createBiblio(db, { titleEn: 'Popular Book', authors: [], language: 'en', subjects: [], genreTags: [] });
    const unpopular = await createBiblio(db, { titleEn: 'Quiet Book', authors: [], language: 'en', subjects: [], genreTags: [] });
    const member = await createMember(db, { name: 'M', barcode: 'MB1', memberType: 'student', status: 'active', consentReadingHistory: false, joinedAt: Date.now() });
    const item1 = await addItem(popular.id, 'P1');
    const item2 = await addItem(popular.id, 'P2');
    const item3 = await addItem(unpopular.id, 'Q1');
    await checkout(db, { memberId: member.id, itemId: item1.id });
    await returnItem(db, { itemId: item1.id });
    await checkout(db, { memberId: member.id, itemId: item2.id });
    await returnItem(db, { itemId: item2.id });
    await checkout(db, { memberId: member.id, itemId: item3.id });

    const top = await mostPopularTitles(db, 5);
    expect(top[0].title).toBe('Popular Book');
    expect(top[0].loanCount).toBe(2);
  });
});

describe('neverBorrowedItems', () => {
  it('lists items with zero checkout events', async () => {
    const b = await createBiblio(db, { titleEn: 'Never Borrowed', authors: [], language: 'en', subjects: [], genreTags: [] });
    await addItem(b.id, 'NB1');
    const result = await neverBorrowedItems(db);
    expect(result.some((r) => r.title === 'Never Borrowed')).toBe(true);
  });
});

describe('overdueCountsByClass', () => {
  it('aggregates overdue items per class without naming members', async () => {
    const member = await createMember(db, { name: 'Private Name', barcode: 'MB2', memberType: 'student', classGroup: 'Class 5', status: 'active', consentReadingHistory: false, joinedAt: Date.now() });
    const item = await addItem('b1', 'OD1');
    const past = Date.now() - 100 * 24 * 60 * 60 * 1000;
    await checkout(db, { memberId: member.id, itemId: item.id }, past);

    const result = await overdueCountsByClass(db);
    expect(result).toEqual([{ classGroup: 'Class 5', overdueCount: 1 }]);
    // sanity: nothing in the report structure carries the member's name
    expect(JSON.stringify(result)).not.toContain('Private Name');
  });
});

describe('donorReport', () => {
  it('counts donated items per donor and how many are still in use', async () => {
    await addItem('b1', 'D1', { acquisitionSource: 'donation', donorName: 'Kind Donor' });
    await addItem('b1', 'D2', { acquisitionSource: 'donation', donorName: 'Kind Donor', status: 'withdrawn' });
    const report = await donorReport(db);
    expect(report[0]).toEqual({ donorName: 'Kind Donor', itemsDonated: 2, itemsStillInUse: 1 });
  });
});

describe('acquisitionStats', () => {
  it('splits purchases and donations and sums purchase spend', async () => {
    await addItem('b1', 'A1', { acquisitionSource: 'purchase', price: 100 });
    await addItem('b1', 'A2', { acquisitionSource: 'donation' });
    const stats = await acquisitionStats(db, 0);
    expect(stats.purchases).toBe(1);
    expect(stats.donations).toBe(1);
    expect(stats.totalSpend).toBe(100);
  });
});

describe('buildAnnualReport', () => {
  it('summarizes the year with no individual reader data', async () => {
    const report = await buildAnnualReport(db, new Date().getFullYear());
    expect(report).toHaveProperty('collectionSize');
    expect(report).toHaveProperty('communityReach');
    expect(JSON.stringify(report)).not.toMatch(/name/i);
  });
});
