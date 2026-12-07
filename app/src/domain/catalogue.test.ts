import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { addItem, createBiblio, findDuplicateCandidates, restoreBiblio, softDeleteBiblio, updateBiblio } from './catalogue';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-catalogue-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

const baseBiblio = {
  authors: ['Sujatha'],
  language: 'ta',
  subjects: [] as string[],
  genreTags: [] as string[],
};

describe('createBiblio / search tokens', () => {
  it('builds search tokens across English and Tamil fields', async () => {
    const b = await createBiblio(db, { ...baseBiblio, titleEn: 'En Iniya Iyanthira', titleTa: 'என் இனிய இயந்திரா' });
    expect(b.searchTokens).toContain('en');
    expect(b.searchTokens).toContain('iniya');
    expect(b.searchTokens.length).toBeGreaterThan(2);
  });
});

describe('soft delete / restore', () => {
  it('hides a deleted record and un-hides it on restore', async () => {
    const b = await createBiblio(db, { ...baseBiblio, titleEn: 'Ponniyin Selvan' });
    await softDeleteBiblio(db, b.id);
    let fresh = await db.biblios.get(b.id);
    expect(fresh!.deletedAt).not.toBeNull();

    await restoreBiblio(db, b.id);
    fresh = await db.biblios.get(b.id);
    expect(fresh!.deletedAt).toBeNull();
  });
});

describe('updateBiblio', () => {
  it('records field-level change history', async () => {
    const b = await createBiblio(db, { ...baseBiblio, titleEn: 'Old Title' });
    await updateBiblio(db, b.id, { titleEn: 'New Title' });
    const history = await db.changeLog.where({ entityType: 'biblio', entityId: b.id }).toArray();
    expect(history).toHaveLength(1);
    expect(history[0].oldValue).toBe('Old Title');
    expect(history[0].newValue).toBe('New Title');
  });
});

describe('addItem', () => {
  it('rejects a duplicate barcode', async () => {
    const b = await createBiblio(db, { ...baseBiblio, titleEn: 'Title' });
    await addItem(db, { biblioId: b.id, barcode: 'BC001', acquisitionSource: 'purchase', status: 'available', itemType: 'standard' });
    await expect(
      addItem(db, { biblioId: b.id, barcode: 'BC001', acquisitionSource: 'purchase', status: 'available', itemType: 'standard' }),
    ).rejects.toThrow();
  });
});

describe('findDuplicateCandidates', () => {
  it('flags an exact ISBN match', async () => {
    await createBiblio(db, { ...baseBiblio, titleEn: 'A Book', isbn: '9781234567897' });
    const candidates = await findDuplicateCandidates(db, { titleEn: 'A Different Title', isbn: '9781234567897', authors: [] });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].reason).toBe('same ISBN');
  });

  it('flags a near-identical title as a likely spelling variant', async () => {
    await createBiblio(db, { ...baseBiblio, titleEn: 'Chandamama Stories' });
    const candidates = await findDuplicateCandidates(db, { titleEn: 'Chandamama Storries', authors: [] });
    expect(candidates.length).toBeGreaterThan(0);
  });

  it('does not flag clearly different titles', async () => {
    await createBiblio(db, { ...baseBiblio, titleEn: 'Alice in Wonderland' });
    const candidates = await findDuplicateCandidates(db, { titleEn: 'The Jungle Book', authors: [] });
    expect(candidates).toHaveLength(0);
  });
});
