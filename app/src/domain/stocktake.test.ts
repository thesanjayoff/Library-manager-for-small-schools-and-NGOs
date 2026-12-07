import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { createBiblio } from './catalogue';
import { finishStocktake, findWeedingCandidates, scanDuringStocktake, startStocktake } from './stocktake';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-stocktake-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

async function addItem(biblioId: string, barcode: string, shelfLocation = 'Shelf A') {
  const item = { id: newId(), biblioId, barcode, acquisitionSource: 'purchase' as const, status: 'available' as const, itemType: 'standard' as const, shelfLocation, createdAt: Date.now(), updatedAt: Date.now() };
  await db.items.add(item);
  return item;
}

describe('stocktake flow', () => {
  it('classifies found, misshelved, unknown, and duplicate scans', async () => {
    const biblio = await createBiblio(db, { titleEn: 'A', authors: [], language: 'en', subjects: [], genreTags: [] });
    const item1 = await addItem(biblio.id, 'BC1', 'Shelf A');
    await addItem(biblio.id, 'BC2', 'Shelf B'); // will be scanned under Shelf A scope -> misshelved

    const stocktake = await startStocktake(db, 'Shelf A');
    const s1 = await scanDuringStocktake(db, stocktake.id, item1.barcode);
    expect(s1.result).toBe('found');
    const s2 = await scanDuringStocktake(db, stocktake.id, 'BC2');
    expect(s2.result).toBe('misshelved');
    const s3 = await scanDuringStocktake(db, stocktake.id, 'NOT-A-REAL-BARCODE');
    expect(s3.result).toBe('unknown');
    const s4 = await scanDuringStocktake(db, stocktake.id, item1.barcode);
    expect(s4.result).toBe('duplicate');
  });

  it('reports unscanned expected items as missing', async () => {
    const biblio = await createBiblio(db, { titleEn: 'Missing Book', authors: [], language: 'en', subjects: [], genreTags: [] });
    const item = await addItem(biblio.id, 'BC-MISSING', 'Shelf A');
    const stocktake = await startStocktake(db, 'Shelf A');
    // never scanned
    const report = await finishStocktake(db, stocktake.id);
    expect(report.missing).toHaveLength(1);
    expect(report.missing[0].itemId).toBe(item.id);
  });
});

describe('findWeedingCandidates', () => {
  it('flags damaged items and never-borrowed old items', async () => {
    const biblio = await createBiblio(db, { titleEn: 'Old Unused Book', authors: [], language: 'en', subjects: [], genreTags: [] });
    const longAgo = Date.now() - 5 * 365 * 24 * 60 * 60 * 1000;
    const item = await addItem(biblio.id, 'BC-OLD');
    await db.items.update(item.id, { createdAt: longAgo });
    const damagedItem = await addItem(biblio.id, 'BC-DMG');
    await db.items.update(damagedItem.id, { status: 'damaged' });

    const candidates = await findWeedingCandidates(db, 3);
    expect(candidates.some((c) => c.itemId === item.id && c.reason === 'never_borrowed')).toBe(true);
    expect(candidates.some((c) => c.itemId === damagedItem.id && c.reason === 'damaged')).toBe(true);
  });
});
