import { describe, expect, it } from 'vitest';
import { buildItemLabel, LABEL_SHEET_LAYOUTS, paginateLabels, pickSymbology } from './labels';
import type { BiblioRecord, Item } from '../db/types';

describe('pickSymbology', () => {
  it('uses EAN-13 for 13-digit barcodes', () => {
    expect(pickSymbology('9780143039433')).toBe('ean13');
  });
  it('uses Code 128 for internal codes', () => {
    expect(pickSymbology('NL-TA-00042')).toBe('code128');
  });
});

describe('buildItemLabel', () => {
  it('truncates a very long title to fit the label', () => {
    const biblio = { titleEn: 'A'.repeat(50), authors: [] } as unknown as BiblioRecord;
    const item = { id: 'i1', barcode: '123', shelfLocation: 'A1' } as unknown as Item;
    const label = buildItemLabel(biblio, item);
    expect(label.shortTitle.length).toBeLessThanOrEqual(28);
    expect(label.shortTitle.endsWith('…')).toBe(true);
  });
});

describe('paginateLabels', () => {
  it('splits labels across sheets by capacity', () => {
    const layout = LABEL_SHEET_LAYOUTS.find((l) => l.id === 'a4_21up')!; // 21 per sheet
    const labels = Array.from({ length: 50 }, (_, i) => i);
    const pages = paginateLabels(labels, layout);
    expect(pages).toHaveLength(3);
    expect(pages[0]).toHaveLength(21);
    expect(pages[2]).toHaveLength(8);
  });

  it('returns one empty page for an empty list, not zero pages', () => {
    const layout = LABEL_SHEET_LAYOUTS[0];
    expect(paginateLabels([], layout)).toEqual([[]]);
  });
});
