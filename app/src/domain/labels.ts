import type { BiblioRecord, Item, Member } from '../db/types';

/** A4 sheet geometry for a common label layout (e.g. 65 labels/sheet, 38.1x21.2mm — similar to Avery L7651). */
export interface LabelSheetLayout {
  id: string;
  name: string;
  columns: number;
  rows: number;
  labelWidthMm: number;
  labelHeightMm: number;
  marginTopMm: number;
  marginLeftMm: number;
  gapXMm: number;
  gapYMm: number;
}

export const LABEL_SHEET_LAYOUTS: LabelSheetLayout[] = [
  { id: 'a4_21up', name: 'A4 — 21 labels (3x7, 63.5x38.1mm)', columns: 3, rows: 7, labelWidthMm: 63.5, labelHeightMm: 38.1, marginTopMm: 15.1, marginLeftMm: 7.2, gapXMm: 2.5, gapYMm: 0 },
  { id: 'a4_65up', name: 'A4 — 65 labels (5x13, 38.1x21.2mm)', columns: 5, rows: 13, labelWidthMm: 38.1, labelHeightMm: 21.2, marginTopMm: 10.7, marginLeftMm: 4.8, gapXMm: 2.5, gapYMm: 0 },
  { id: 'a4_24up', name: 'A4 — 24 labels (3x8, 70x33.9mm)', columns: 3, rows: 8, labelWidthMm: 70, labelHeightMm: 33.9, marginTopMm: 13, marginLeftMm: 7, gapXMm: 0, gapYMm: 0 },
  { id: 'spine_small', name: 'Spine labels — 19x50mm strips', columns: 4, rows: 10, labelWidthMm: 19, labelHeightMm: 50, marginTopMm: 10, marginLeftMm: 10, gapXMm: 3, gapYMm: 2 },
];

export type BarcodeSymbology = 'code128' | 'ean13';

export interface ItemLabelData {
  itemId: string;
  barcode: string;
  symbology: BarcodeSymbology;
  shortTitle: string;
  shelfLocation?: string;
  accessionNumber?: string;
}

/** Picks EAN-13 for a valid 13-digit ISBN-derived barcode, Code 128 for anything else (internal codes, accession numbers). */
export function pickSymbology(barcode: string): BarcodeSymbology {
  return /^\d{13}$/.test(barcode) ? 'ean13' : 'code128';
}

export function buildItemLabel(biblio: BiblioRecord, item: Item): ItemLabelData {
  const title = biblio.titleEn || biblio.titleTa || '(untitled)';
  return {
    itemId: item.id,
    barcode: item.barcode,
    symbology: pickSymbology(item.barcode),
    shortTitle: title.length > 28 ? title.slice(0, 27) + '…' : title,
    shelfLocation: item.shelfLocation,
    accessionNumber: item.accessionNumber,
  };
}

export interface MemberCardData {
  memberId: string;
  barcode: string;
  name: string;
  classGroup?: string;
  memberType: string;
}

export function buildMemberCard(member: Member): MemberCardData {
  return {
    memberId: member.id,
    barcode: member.barcode,
    name: member.name,
    classGroup: member.classGroup,
    memberType: member.memberType,
  };
}

/** Splits any list of labels into sheets of `layout.columns * layout.rows`, for pagination when printing. */
export function paginateLabels<T>(labels: T[], layout: LabelSheetLayout): T[][] {
  const perSheet = layout.columns * layout.rows;
  const pages: T[][] = [];
  for (let i = 0; i < labels.length; i += perSheet) {
    pages.push(labels.slice(i, i + perSheet));
  }
  return pages.length ? pages : [[]];
}
