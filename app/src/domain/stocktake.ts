import type { NoolagamDB } from '../db/schema';
import type { Stocktake, StocktakeScan } from '../db/types';
import { newId } from './ids';
import { recordAudit } from './audit';

export async function startStocktake(db: NoolagamDB, shelfScope?: string, now = Date.now()): Promise<Stocktake> {
  const stocktake: Stocktake = { id: newId(), shelfScope, startedAt: now, status: 'in_progress' };
  await db.stocktakes.add(stocktake);
  return stocktake;
}

/**
 * Scans one barcode during a shelf stocktake. Works fully offline: it only
 * needs the local catalogue, and classifies the scan immediately so the
 * volunteer gets instant feedback while walking the shelf.
 */
export async function scanDuringStocktake(db: NoolagamDB, stocktakeId: string, barcode: string, now = Date.now()): Promise<StocktakeScan> {
  const alreadyScanned = await db.stocktakeScans.where({ stocktakeId, barcode }).first();
  let result: StocktakeScan['result'];
  if (alreadyScanned) {
    result = 'duplicate';
  } else {
    const item = await db.items.where('barcode').equals(barcode).first();
    if (!item || item.deletedAt) {
      result = 'unknown';
    } else {
      const stocktake = await db.stocktakes.get(stocktakeId);
      const shelfScope = stocktake?.shelfScope;
      result = shelfScope && item.shelfLocation && item.shelfLocation !== shelfScope ? 'misshelved' : 'found';
    }
  }
  const scan: StocktakeScan = { id: newId(), stocktakeId, barcode, ts: now, result };
  await db.stocktakeScans.add(scan);
  return scan;
}

export interface StocktakeReport {
  found: number;
  misshelved: number;
  unknown: number;
  duplicates: number;
  missing: Array<{ itemId: string; barcode: string; title?: string }>;
}

/**
 * Finishes a stocktake and computes the full report: everything expected on
 * the shelf-scope that was never scanned counts as missing.
 */
export async function finishStocktake(db: NoolagamDB, stocktakeId: string, now = Date.now()): Promise<StocktakeReport> {
  const stocktake = await db.stocktakes.get(stocktakeId);
  if (!stocktake) throw new Error('Stocktake not found');
  const scans = await db.stocktakeScans.where({ stocktakeId }).toArray();
  const scannedBarcodes = new Set(scans.filter((s) => s.result !== 'duplicate').map((s) => s.barcode));

  const expectedItems = await db.items
    .filter((i) => !i.deletedAt && i.status !== 'lost' && i.status !== 'withdrawn' && (!stocktake.shelfScope || i.shelfLocation === stocktake.shelfScope))
    .toArray();

  const missing: StocktakeReport['missing'] = [];
  for (const item of expectedItems) {
    if (!scannedBarcodes.has(item.barcode)) {
      const biblio = await db.biblios.get(item.biblioId);
      missing.push({ itemId: item.id, barcode: item.barcode, title: biblio?.titleEn ?? biblio?.titleTa });
    }
  }

  const summary: Stocktake['summary'] = {
    found: scans.filter((s) => s.result === 'found').length,
    misshelved: scans.filter((s) => s.result === 'misshelved').length,
    unknown: scans.filter((s) => s.result === 'unknown').length,
    duplicates: scans.filter((s) => s.result === 'duplicate').length,
    missing: missing.length,
  };
  await db.stocktakes.update(stocktakeId, { status: 'completed', finishedAt: now, summary });
  await recordAudit(db, { action: 'finish_stocktake', entityType: 'stocktake', entityId: stocktakeId });

  return { found: summary.found, misshelved: summary.misshelved, unknown: summary.unknown, duplicates: summary.duplicates, missing };
}

export interface WeedingCandidate {
  itemId: string;
  biblioId: string;
  title: string;
  reason: 'never_borrowed' | 'damaged' | 'not_borrowed_in_years';
  lastBorrowedAt?: number;
}

/** Suggests items for weeding: damaged, or not borrowed within `yearsThreshold`. */
export async function findWeedingCandidates(db: NoolagamDB, yearsThreshold = 3, now = Date.now()): Promise<WeedingCandidate[]> {
  const cutoff = now - yearsThreshold * 365 * 24 * 60 * 60 * 1000;
  const items = await db.items.filter((i) => !i.deletedAt && i.status !== 'withdrawn').toArray();
  const candidates: WeedingCandidate[] = [];
  for (const item of items) {
    const biblio = await db.biblios.get(item.biblioId);
    const title = biblio?.titleEn ?? biblio?.titleTa ?? '(unknown)';
    if (item.status === 'damaged') {
      candidates.push({ itemId: item.id, biblioId: item.biblioId, title, reason: 'damaged' });
      continue;
    }
    const loans = await db.loanEvents.where({ itemId: item.id, type: 'checkout' }).toArray();
    if (loans.length === 0 && item.createdAt < cutoff) {
      candidates.push({ itemId: item.id, biblioId: item.biblioId, title, reason: 'never_borrowed' });
    } else if (loans.length > 0) {
      const lastBorrowedAt = Math.max(...loans.map((l) => l.ts));
      if (lastBorrowedAt < cutoff) {
        candidates.push({ itemId: item.id, biblioId: item.biblioId, title, reason: 'not_borrowed_in_years', lastBorrowedAt });
      }
    }
  }
  return candidates;
}
