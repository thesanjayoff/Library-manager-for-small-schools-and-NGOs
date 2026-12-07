import { describe, expect, it } from 'vitest';
import type { BiblioRecord } from '../db/types';
import { biblioToMarcRecord, marcRecordToBiblioInput, parseIso2709, parseMarcXml, serializeIso2709, serializeMarcXml } from './marc';

function makeBiblio(overrides: Partial<BiblioRecord> = {}): BiblioRecord {
  return {
    id: 'b1',
    titleEn: 'Panchatantra Tales',
    titleTa: 'பஞ்சதந்திரக் கதைகள்',
    authors: ['Vishnu Sharma', 'Second Author'],
    translator: 'Translator Name',
    publisher: 'Vidyarthi Publications',
    year: 2015,
    isbn: '9788171782334',
    language: 'en',
    subjects: ['Fables', 'Folk tales'],
    genreTags: [],
    series: 'Classic Tales',
    pages: 120,
    notes: 'Donated by alumni',
    searchTokens: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('MARC21 round trip via MARCXML', () => {
  it('preserves title, authors, isbn, publisher, year, subjects through XML', () => {
    const biblio = makeBiblio();
    const marcRecord = biblioToMarcRecord(biblio);
    const xml = serializeMarcXml([marcRecord]);
    expect(xml).toContain('Panchatantra Tales');

    const parsed = parseMarcXml(xml);
    expect(parsed).toHaveLength(1);
    const back = marcRecordToBiblioInput(parsed[0]);
    expect(back.titleEn).toBe('Panchatantra Tales');
    expect(back.titleTa).toBe('பஞ்சதந்திரக் கதைகள்');
    expect(back.authors).toContain('Vishnu Sharma');
    expect(back.authors).toContain('Second Author');
    expect(back.translator).toBe('Translator Name');
    expect(back.isbn).toBe('9788171782334');
    expect(back.publisher).toBe('Vidyarthi Publications');
    expect(back.year).toBe(2015);
    expect(back.subjects).toEqual(['Fables', 'Folk tales']);
    expect(back.series).toBe('Classic Tales');
    expect(back.pages).toBe(120);
  });

  it('escapes special XML characters safely', () => {
    const biblio = makeBiblio({ titleEn: 'Tom & Jerry <Adventures>', subjects: [] });
    const xml = serializeMarcXml([biblioToMarcRecord(biblio)]);
    expect(xml).not.toContain('<Adventures>');
    expect(xml).toContain('&amp;');
    const parsed = parseMarcXml(xml);
    expect(marcRecordToBiblioInput(parsed[0]).titleEn).toBe('Tom & Jerry <Adventures>');
  });
});

describe('ISO 2709 binary MARC round trip', () => {
  it('encodes and decodes a record', () => {
    const biblio = makeBiblio({ titleTa: undefined });
    const marcRecord = biblioToMarcRecord(biblio);
    const binary = serializeIso2709(marcRecord);
    expect(binary.length).toBeGreaterThan(24);

    const parsed = parseIso2709(binary);
    expect(parsed).toHaveLength(1);
    const back = marcRecordToBiblioInput(parsed[0]);
    expect(back.titleEn).toBe('Panchatantra Tales');
    expect(back.isbn).toBe('9788171782334');
    expect(back.publisher).toBe('Vidyarthi Publications');
  });

  it('decodes multiple concatenated records', () => {
    const r1 = serializeIso2709(biblioToMarcRecord(makeBiblio({ titleEn: 'Book One', titleTa: undefined })));
    const r2 = serializeIso2709(biblioToMarcRecord(makeBiblio({ titleEn: 'Book Two', titleTa: undefined })));
    const parsed = parseIso2709(r1 + r2);
    expect(parsed).toHaveLength(2);
    expect(marcRecordToBiblioInput(parsed[0]).titleEn).toBe('Book One');
    expect(marcRecordToBiblioInput(parsed[1]).titleEn).toBe('Book Two');
  });
});
