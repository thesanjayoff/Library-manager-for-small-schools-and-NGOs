import Papa from 'papaparse';
import ExcelJS from 'exceljs';
import type { NoolagamDB } from '../db/schema';
import type { BiblioRecord, Item } from '../db/types';
import { findDuplicateCandidates } from './catalogue';

export interface ImportFieldDef {
  key: string;
  label: string;
  aliases: string[]; // lower-cased header names that should auto-map to this field
  required?: boolean;
}

export const BIBLIO_IMPORT_FIELDS: ImportFieldDef[] = [
  { key: 'titleEn', label: 'Title (English)', aliases: ['title', 'title en', 'english title', 'book name'], required: true },
  { key: 'titleTa', label: 'Title (Tamil)', aliases: ['title ta', 'tamil title', 'தலைப்பு'] },
  { key: 'authors', label: 'Author(s)', aliases: ['author', 'authors', 'writer', 'ஆசிரியர்'] },
  { key: 'publisher', label: 'Publisher', aliases: ['publisher', 'publication'] },
  { key: 'year', label: 'Year', aliases: ['year', 'published year', 'publication year'] },
  { key: 'isbn', label: 'ISBN', aliases: ['isbn', 'isbn13', 'isbn-13'] },
  { key: 'language', label: 'Language', aliases: ['language', 'lang'] },
  { key: 'subjects', label: 'Subjects', aliases: ['subject', 'subjects', 'tags', 'genre'] },
  { key: 'pages', label: 'Pages', aliases: ['pages', 'page count'] },
  { key: 'barcode', label: 'Item Barcode', aliases: ['barcode', 'item barcode', 'copy barcode'] },
  { key: 'accessionNumber', label: 'Accession Number', aliases: ['accession', 'accession number', 'acc no'] },
  { key: 'shelfLocation', label: 'Shelf Location', aliases: ['shelf', 'shelf location', 'location'] },
  { key: 'price', label: 'Price', aliases: ['price', 'cost', 'amount'] },
  { key: 'acquisitionSource', label: 'Acquisition Source', aliases: ['source', 'acquisition', 'purchase or donation'] },
  { key: 'donorName', label: 'Donor Name', aliases: ['donor', 'donor name'] },
];

export type ColumnMapping = Record<string, string | null>; // header -> field key

export function autoMapColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  for (const header of headers) {
    const normalized = header.trim().toLowerCase();
    const match = BIBLIO_IMPORT_FIELDS.find((f) => f.aliases.includes(normalized));
    mapping[header] = match?.key ?? null;
  }
  return mapping;
}

export interface ParsedRow {
  rowNumber: number;
  raw: Record<string, string>;
}

export function parseCsv(text: string): { headers: string[]; rows: ParsedRow[] } {
  const result = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
  const headers = result.meta.fields ?? [];
  const rows = result.data.map((raw, i) => ({ rowNumber: i + 2, raw })); // +2: header is row 1, data is 1-indexed after it
  return { headers, rows };
}

export async function parseExcel(buffer: ArrayBuffer): Promise<{ headers: string[]; rows: ParsedRow[] }> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell((cell, colNumber) => {
    headers[colNumber - 1] = String(cell.value ?? '').trim();
  });
  const rows: ParsedRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const raw: Record<string, string> = {};
    headers.forEach((header, i) => {
      const cell = row.getCell(i + 1);
      raw[header] = cell.value != null ? String(cell.value) : '';
    });
    rows.push({ rowNumber, raw });
  });
  return { headers, rows };
}

export interface MappedImportRow {
  rowNumber: number;
  biblio: Partial<BiblioRecord>;
  item: Partial<Item>;
  errors: string[];
  duplicateOf?: string; // biblio id, if a likely duplicate was found
}

function applyMapping(raw: Record<string, string>, mapping: ColumnMapping): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [header, field] of Object.entries(mapping)) {
    if (field && raw[header] !== undefined) out[field] = raw[header];
  }
  return out;
}

export function validateMappedRow(fields: Record<string, string>): string[] {
  const errors: string[] = [];
  if (!fields.titleEn?.trim() && !fields.titleTa?.trim()) {
    errors.push('Missing title: at least one of English or Tamil title is required.');
  }
  if (fields.year && !/^\d{3,4}$/.test(fields.year.trim())) {
    errors.push(`Invalid year: "${fields.year}".`);
  }
  if (fields.isbn && fields.isbn.replace(/[^0-9Xx]/g, '').length > 0 && ![10, 13].includes(fields.isbn.replace(/[^0-9Xx]/g, '').length)) {
    errors.push(`ISBN "${fields.isbn}" is not 10 or 13 digits.`);
  }
  if (fields.price && isNaN(Number(fields.price))) {
    errors.push(`Invalid price: "${fields.price}".`);
  }
  return errors;
}

/**
 * Maps raw spreadsheet rows to catalogue records, validates each, and flags
 * fuzzy duplicates against the existing catalogue — all before anything is
 * written, so the volunteer sees a full preview and can fix mapping or data.
 */
export async function buildImportPreview(db: NoolagamDB, rows: ParsedRow[], mapping: ColumnMapping): Promise<MappedImportRow[]> {
  const results: MappedImportRow[] = [];
  for (const row of rows) {
    const fields = applyMapping(row.raw, mapping);
    const errors = validateMappedRow(fields);
    const biblio: Partial<BiblioRecord> = {
      titleEn: fields.titleEn?.trim() || undefined,
      titleTa: fields.titleTa?.trim() || undefined,
      authors: fields.authors ? fields.authors.split(/[,;]/).map((a) => a.trim()).filter(Boolean) : [],
      publisher: fields.publisher?.trim() || undefined,
      year: fields.year ? parseInt(fields.year, 10) : undefined,
      isbn: fields.isbn ? fields.isbn.replace(/[^0-9Xx]/g, '') : undefined,
      language: fields.language?.trim() || 'en',
      subjects: fields.subjects ? fields.subjects.split(/[,;]/).map((s) => s.trim()).filter(Boolean) : [],
      pages: fields.pages ? parseInt(fields.pages, 10) : undefined,
    };
    const item: Partial<Item> = {
      barcode: fields.barcode?.trim() || undefined,
      accessionNumber: fields.accessionNumber?.trim() || undefined,
      shelfLocation: fields.shelfLocation?.trim() || undefined,
      price: fields.price ? Number(fields.price) : undefined,
      acquisitionSource: /donat/i.test(fields.acquisitionSource ?? '') ? 'donation' : 'purchase',
      donorName: fields.donorName?.trim() || undefined,
    };
    let duplicateOf: string | undefined;
    if (errors.length === 0 && (biblio.titleEn || biblio.titleTa)) {
      const dups = await findDuplicateCandidates(db, { titleEn: biblio.titleEn, titleTa: biblio.titleTa, isbn: biblio.isbn, authors: biblio.authors ?? [] });
      duplicateOf = dups[0]?.biblio.id;
    }
    results.push({ rowNumber: row.rowNumber, biblio, item, errors, duplicateOf });
  }
  return results;
}

export function exportBibliosToCsv(biblios: BiblioRecord[], itemsByBiblio: Map<string, Item[]>): string {
  const rows = biblios.map((b) => {
    const items = itemsByBiblio.get(b.id) ?? [];
    return {
      titleEn: b.titleEn ?? '',
      titleTa: b.titleTa ?? '',
      authors: b.authors.join('; '),
      publisher: b.publisher ?? '',
      year: b.year ?? '',
      isbn: b.isbn ?? '',
      language: b.language,
      subjects: b.subjects.join('; '),
      pages: b.pages ?? '',
      copies: items.length,
      barcodes: items.map((i) => i.barcode).join('; '),
      shelfLocation: b.shelfLocation ?? '',
    };
  });
  return Papa.unparse(rows);
}

export async function exportBibliosToExcel(biblios: BiblioRecord[], itemsByBiblio: Map<string, Item[]>): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Catalogue');
  sheet.columns = [
    { header: 'Title (English)', key: 'titleEn', width: 30 },
    { header: 'Title (Tamil)', key: 'titleTa', width: 30 },
    { header: 'Authors', key: 'authors', width: 25 },
    { header: 'Publisher', key: 'publisher', width: 20 },
    { header: 'Year', key: 'year', width: 8 },
    { header: 'ISBN', key: 'isbn', width: 16 },
    { header: 'Language', key: 'language', width: 10 },
    { header: 'Subjects', key: 'subjects', width: 25 },
    { header: 'Pages', key: 'pages', width: 8 },
    { header: 'Copies', key: 'copies', width: 8 },
    { header: 'Barcodes', key: 'barcodes', width: 30 },
    { header: 'Shelf Location', key: 'shelfLocation', width: 16 },
  ];
  for (const b of biblios) {
    const items = itemsByBiblio.get(b.id) ?? [];
    sheet.addRow({
      titleEn: b.titleEn ?? '',
      titleTa: b.titleTa ?? '',
      authors: b.authors.join('; '),
      publisher: b.publisher ?? '',
      year: b.year ?? '',
      isbn: b.isbn ?? '',
      language: b.language,
      subjects: b.subjects.join('; '),
      pages: b.pages ?? '',
      copies: items.length,
      barcodes: items.map((i) => i.barcode).join('; '),
      shelfLocation: b.shelfLocation ?? '',
    });
  }
  return workbook.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}

export interface AccessionRegisterRow {
  accessionNumber: string;
  barcode: string;
  title: string;
  author: string;
  acquisitionSource: string;
  donorName?: string;
  price?: number;
  dateAdded: string;
}

/** A printable accession register, the traditional ledger of what entered the collection and when. */
export function buildAccessionRegister(biblios: Map<string, BiblioRecord>, items: Item[]): AccessionRegisterRow[] {
  return items
    .filter((i) => !i.deletedAt)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((item) => {
      const biblio = biblios.get(item.biblioId);
      return {
        accessionNumber: item.accessionNumber ?? '',
        barcode: item.barcode,
        title: biblio?.titleEn ?? biblio?.titleTa ?? '(unknown title)',
        author: biblio?.authors?.join(', ') ?? '',
        acquisitionSource: item.acquisitionSource,
        donorName: item.donorName,
        price: item.price,
        dateAdded: new Date(item.createdAt).toISOString().slice(0, 10),
      };
    });
}
