import type { NoolagamDB } from '../db/schema';
import type { BiblioRecord, Item } from '../db/types';
import { newId } from './ids';
import { buildSearchTokens, normalizeForSearch } from './text';
import { recordAudit } from './audit';
import { logChange } from './changelog';

export type NewBiblio = Omit<BiblioRecord, 'id' | 'searchTokens' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'fieldUpdatedAt'>;

function tokensFor(b: Pick<BiblioRecord, 'titleEn' | 'titleTa' | 'subtitleEn' | 'subtitleTa' | 'authors' | 'subjects' | 'series' | 'isbn'>): string[] {
  return buildSearchTokens([b.titleEn, b.titleTa, b.subtitleEn, b.subtitleTa, ...(b.authors ?? []), ...(b.subjects ?? []), b.series, b.isbn]);
}

export async function createBiblio(db: NoolagamDB, data: NewBiblio, actorStaffId?: string, now = Date.now()): Promise<BiblioRecord> {
  const record: BiblioRecord = {
    ...data,
    id: newId(),
    searchTokens: tokensFor(data),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  await db.biblios.add(record);
  await recordAudit(db, { action: 'create_biblio', entityType: 'biblio', entityId: record.id, actorStaffId });
  return record;
}

export async function updateBiblio(
  db: NoolagamDB,
  id: string,
  patch: Partial<NewBiblio>,
  actorStaffId?: string,
  now = Date.now(),
): Promise<void> {
  const existing = await db.biblios.get(id);
  if (!existing) throw new Error('Biblio record not found');
  const merged = { ...existing, ...patch };
  const fieldUpdatedAt = { ...(existing.fieldUpdatedAt ?? {}) };
  for (const key of Object.keys(patch) as Array<keyof NewBiblio>) {
    if (existing[key] !== (merged as BiblioRecord)[key]) {
      await logChange(db, { entityType: 'biblio', entityId: id, field: key, oldValue: existing[key], newValue: (merged as BiblioRecord)[key], actorStaffId });
      fieldUpdatedAt[key] = now;
    }
  }
  await db.biblios.update(id, { ...patch, searchTokens: tokensFor(merged), updatedAt: now, fieldUpdatedAt });
}

/** Soft delete: the record is hidden everywhere but kept, with an undo window. */
export async function softDeleteBiblio(db: NoolagamDB, id: string, actorStaffId?: string, now = Date.now()): Promise<void> {
  const existing = await db.biblios.get(id);
  await db.biblios.update(id, { deletedAt: now, updatedAt: now, fieldUpdatedAt: { ...(existing?.fieldUpdatedAt ?? {}), deletedAt: now } });
  await recordAudit(db, { action: 'delete_biblio', entityType: 'biblio', entityId: id, actorStaffId });
}

export async function restoreBiblio(db: NoolagamDB, id: string, actorStaffId?: string, now = Date.now()): Promise<void> {
  const existing = await db.biblios.get(id);
  await db.biblios.update(id, { deletedAt: null, updatedAt: now, fieldUpdatedAt: { ...(existing?.fieldUpdatedAt ?? {}), deletedAt: now } });
  await recordAudit(db, { action: 'restore_biblio', entityType: 'biblio', entityId: id, actorStaffId });
}

export type NewItem = Omit<Item, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'fieldUpdatedAt'>;

export async function addItem(db: NoolagamDB, data: NewItem, actorStaffId?: string, now = Date.now()): Promise<Item> {
  const byBarcode = await db.items.where('barcode').equals(data.barcode).first();
  if (byBarcode) throw new Error(`Barcode ${data.barcode} is already in use.`);
  const item: Item = { ...data, id: newId(), createdAt: now, updatedAt: now, deletedAt: null };
  await db.items.add(item);
  await recordAudit(db, { action: 'add_item', entityType: 'item', entityId: item.id, actorStaffId });
  return item;
}

export async function softDeleteItem(db: NoolagamDB, id: string, actorStaffId?: string, now = Date.now()): Promise<void> {
  const existing = await db.items.get(id);
  await db.items.update(id, { deletedAt: now, updatedAt: now, fieldUpdatedAt: { ...(existing?.fieldUpdatedAt ?? {}), deletedAt: now } });
  await recordAudit(db, { action: 'delete_item', entityType: 'item', entityId: id, actorStaffId });
}

export async function restoreItem(db: NoolagamDB, id: string, actorStaffId?: string, now = Date.now()): Promise<void> {
  const existing = await db.items.get(id);
  await db.items.update(id, { deletedAt: null, updatedAt: now, fieldUpdatedAt: { ...(existing?.fieldUpdatedAt ?? {}), deletedAt: now } });
  await recordAudit(db, { action: 'restore_item', entityType: 'item', entityId: id, actorStaffId });
}

/** Generates a sequential accession number like "ACC-2026-00042" for libraries without one. */
export async function nextAccessionNumber(db: NoolagamDB, year = new Date().getFullYear()): Promise<string> {
  const count = await db.items.count();
  return `ACC-${year}-${String(count + 1).padStart(5, '0')}`;
}

/** Generates an internal catalogue code for books with no ISBN, e.g. "NL-TA-00123". */
export async function nextInternalCode(db: NoolagamDB, language: string): Promise<string> {
  const count = await db.biblios.count();
  const langTag = language.toUpperCase().slice(0, 2);
  return `NL-${langTag}-${String(count + 1).padStart(5, '0')}`;
}

export interface DuplicateCandidate {
  biblio: BiblioRecord;
  score: number;
  reason: string;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = new Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = temp;
    }
  }
  return dp[n];
}

function similarity(a: string, b: string): number {
  const an = normalizeForSearch(a);
  const bn = normalizeForSearch(b);
  if (!an || !bn) return 0;
  const dist = levenshtein(an, bn);
  return 1 - dist / Math.max(an.length, bn.length);
}

/**
 * Fuzzy duplicate detection across English and Tamil titles and ISBN, used
 * during manual entry and bulk import. Catches near-matches (spelling
 * variants, transliteration differences) that an exact-match check would miss.
 */
export async function findDuplicateCandidates(db: NoolagamDB, candidate: Pick<BiblioRecord, 'titleEn' | 'titleTa' | 'isbn' | 'authors'>): Promise<DuplicateCandidate[]> {
  const all = await db.biblios.filter((b) => !b.deletedAt).toArray();
  const results: DuplicateCandidate[] = [];
  for (const existing of all) {
    if (candidate.isbn && existing.isbn && candidate.isbn === existing.isbn) {
      results.push({ biblio: existing, score: 1, reason: 'same ISBN' });
      continue;
    }
    let best = 0;
    let reason = '';
    if (candidate.titleEn && existing.titleEn) {
      const s = similarity(candidate.titleEn, existing.titleEn);
      if (s > best) {
        best = s;
        reason = 'similar English title';
      }
    }
    if (candidate.titleTa && existing.titleTa) {
      const s = similarity(candidate.titleTa, existing.titleTa);
      if (s > best) {
        best = s;
        reason = 'similar Tamil title';
      }
    }
    if (best >= 0.8) {
      results.push({ biblio: existing, score: best, reason });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 5);
}
