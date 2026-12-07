import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { createBiblio } from './catalogue';
import {
  autoMapColumns,
  buildAccessionRegister,
  buildImportPreview,
  exportBibliosToCsv,
  exportBibliosToExcel,
  parseCsv,
  parseExcel,
  validateMappedRow,
} from './importExport';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-importexport-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

describe('autoMapColumns', () => {
  it('maps common header spellings to the right field', () => {
    const mapping = autoMapColumns(['Book Name', 'Author', 'ISBN13', 'Publication Year']);
    expect(mapping['Book Name']).toBe('titleEn');
    expect(mapping['Author']).toBe('authors');
    expect(mapping['ISBN13']).toBe('isbn');
    expect(mapping['Publication Year']).toBe('year');
  });

  it('leaves unknown headers unmapped', () => {
    const mapping = autoMapColumns(['Random Column']);
    expect(mapping['Random Column']).toBeNull();
  });
});

describe('parseCsv', () => {
  it('parses headers and rows from an existing register export', () => {
    const csv = 'Book Name,Author,ISBN\nTom Sawyer,Mark Twain,9780143039433\n';
    const { headers, rows } = parseCsv(csv);
    expect(headers).toEqual(['Book Name', 'Author', 'ISBN']);
    expect(rows).toHaveLength(1);
    expect(rows[0].raw['Book Name']).toBe('Tom Sawyer');
  });
});

describe('validateMappedRow', () => {
  it('requires at least one title', () => {
    expect(validateMappedRow({})).toContain('Missing title: at least one of English or Tamil title is required.');
  });

  it('rejects a malformed year', () => {
    const errors = validateMappedRow({ titleEn: 'A Book', year: 'not-a-year' });
    expect(errors.some((e) => e.includes('year'))).toBe(true);
  });

  it('rejects an ISBN of the wrong length', () => {
    const errors = validateMappedRow({ titleEn: 'A Book', isbn: '12345' });
    expect(errors.some((e) => e.includes('ISBN'))).toBe(true);
  });

  it('accepts a clean row', () => {
    expect(validateMappedRow({ titleEn: 'A Book', year: '2020', isbn: '9780143039433' })).toEqual([]);
  });
});

describe('buildImportPreview', () => {
  it('produces per-row errors and flags likely duplicates against the existing catalogue', async () => {
    await createBiblio(db, { titleEn: 'Panchatantra Tales', authors: [], language: 'en', subjects: [], genreTags: [] });

    const { headers, rows } = parseCsv('Book Name,Author,Publication Year\nPanchatantra Tales,,2020\n,Nobody,abc\n');
    const mapping = autoMapColumns(headers);
    const preview = await buildImportPreview(db, rows, mapping);

    expect(preview).toHaveLength(2);
    expect(preview[0].errors).toEqual([]);
    expect(preview[0].duplicateOf).toBeDefined();
    expect(preview[1].errors.length).toBeGreaterThan(0); // missing title AND bad year
  });
});

describe('export round trip', () => {
  it('exports to CSV containing the catalogue data', async () => {
    const b = await createBiblio(db, { titleEn: 'Exported Book', authors: ['Author A'], language: 'en', subjects: [], genreTags: [], isbn: '9780143039433' });
    const csv = exportBibliosToCsv([b], new Map());
    expect(csv).toContain('Exported Book');
    expect(csv).toContain('9780143039433');
  });

  it('exports to an Excel workbook that can be read back', async () => {
    const b = await createBiblio(db, { titleEn: 'Excel Book', authors: [], language: 'en', subjects: [], genreTags: [] });
    const buffer = await exportBibliosToExcel([b], new Map());
    expect(buffer.byteLength).toBeGreaterThan(0);
    const { headers, rows } = await parseExcel(buffer);
    expect(headers).toContain('Title (English)');
    expect(rows[0].raw['Title (English)']).toBe('Excel Book');
  });
});

describe('buildAccessionRegister', () => {
  it('lists items in acquisition order with title and source', () => {
    const b = { id: 'b1', titleEn: 'Register Book', authors: ['A'] } as never;
    const items = [
      { id: 'i1', biblioId: 'b1', barcode: 'BC1', accessionNumber: 'ACC-1', acquisitionSource: 'donation', donorName: 'A Donor', createdAt: 1, status: 'available', itemType: 'standard', updatedAt: 1 } as never,
    ];
    const register = buildAccessionRegister(new Map([['b1', b]]), items);
    expect(register[0].title).toBe('Register Book');
    expect(register[0].donorName).toBe('A Donor');
  });
});
