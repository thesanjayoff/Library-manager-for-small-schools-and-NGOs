import dayjs from 'dayjs';
import type { NoolagamDB } from '../db/schema';

export interface TimeSeriesPoint {
  period: string; // 'YYYY-MM-DD' or 'YYYY-MM'
  count: number;
}

/** Books lent per day or month, for a simple trend chart. Aggregate only — no member identity. */
export async function loansOverTime(db: NoolagamDB, granularity: 'day' | 'month', since: number): Promise<TimeSeriesPoint[]> {
  const events = await db.loanEvents.where('type').equals('checkout').and((e) => e.ts >= since).toArray();
  const buckets = new Map<string, number>();
  for (const e of events) {
    const period = dayjs(e.ts).format(granularity === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM');
    buckets.set(period, (buckets.get(period) ?? 0) + 1);
  }
  return Array.from(buckets.entries())
    .map(([period, count]) => ({ period, count }))
    .sort((a, b) => a.period.localeCompare(b.period));
}

export interface TitlePopularity {
  biblioId: string;
  title: string;
  loanCount: number;
}

export async function mostPopularTitles(db: NoolagamDB, limit = 10): Promise<TitlePopularity[]> {
  const events = await db.loanEvents.where('type').equals('checkout').toArray();
  const countByItem = new Map<string, number>();
  for (const e of events) countByItem.set(e.itemId, (countByItem.get(e.itemId) ?? 0) + 1);

  const countByBiblio = new Map<string, number>();
  for (const [itemId, count] of countByItem) {
    const item = await db.items.get(itemId);
    if (!item) continue;
    countByBiblio.set(item.biblioId, (countByBiblio.get(item.biblioId) ?? 0) + count);
  }
  const results: TitlePopularity[] = [];
  for (const [biblioId, loanCount] of countByBiblio) {
    const biblio = await db.biblios.get(biblioId);
    results.push({ biblioId, title: biblio?.titleEn ?? biblio?.titleTa ?? '(unknown)', loanCount });
  }
  return results.sort((a, b) => b.loanCount - a.loanCount).slice(0, limit);
}

export async function neverBorrowedItems(db: NoolagamDB): Promise<Array<{ itemId: string; title: string }>> {
  const items = await db.items.filter((i) => !i.deletedAt).toArray();
  const borrowedItemIds = new Set((await db.loanEvents.where('type').equals('checkout').toArray()).map((e) => e.itemId));
  const results: Array<{ itemId: string; title: string }> = [];
  for (const item of items) {
    if (borrowedItemIds.has(item.id)) continue;
    const biblio = await db.biblios.get(item.biblioId);
    results.push({ itemId: item.id, title: biblio?.titleEn ?? biblio?.titleTa ?? '(unknown)' });
  }
  return results;
}

export interface OverdueByClass {
  classGroup: string;
  overdueCount: number;
}

/** Class-level aggregate only — never names individual overdue borrowers (see README privacy design). */
export async function overdueCountsByClass(db: NoolagamDB, now = Date.now()): Promise<OverdueByClass[]> {
  const activeLoans = await db.loans.where('status').equals('active').and((l) => l.dueDate < now).toArray();
  const counts = new Map<string, number>();
  for (const loan of activeLoans) {
    if (!loan.memberId) continue;
    const member = await db.members.get(loan.memberId);
    const group = member?.classGroup ?? 'Unassigned';
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([classGroup, overdueCount]) => ({ classGroup, overdueCount }));
}

export async function itemsLostCount(db: NoolagamDB): Promise<number> {
  return db.items.where('status').equals('lost').count();
}

export interface CollectionBreakdown {
  byLanguage: Record<string, number>;
  byAgeBand: Record<string, number>;
  total: number;
}

export async function collectionBreakdown(db: NoolagamDB): Promise<CollectionBreakdown> {
  const biblios = await db.biblios.filter((b) => !b.deletedAt).toArray();
  const byLanguage: Record<string, number> = {};
  const byAgeBand: Record<string, number> = {};
  for (const b of biblios) {
    byLanguage[b.language] = (byLanguage[b.language] ?? 0) + 1;
    const band = b.ageBand ?? 'unspecified';
    byAgeBand[band] = (byAgeBand[band] ?? 0) + 1;
  }
  return { byLanguage, byAgeBand, total: biblios.length };
}

export interface AcquisitionStats {
  purchases: number;
  donations: number;
  totalSpend: number;
}

export async function acquisitionStats(db: NoolagamDB, since: number): Promise<AcquisitionStats> {
  const items = await db.items.filter((i) => i.createdAt >= since).toArray();
  let purchases = 0;
  let donations = 0;
  let totalSpend = 0;
  for (const item of items) {
    if (item.acquisitionSource === 'donation') donations++;
    else {
      purchases++;
      totalSpend += item.price ?? 0;
    }
  }
  return { purchases, donations, totalSpend };
}

/** Hour-of-day histogram of checkouts/returns, to see when the library is busiest. */
export async function busiestHours(db: NoolagamDB): Promise<number[]> {
  const histogram = new Array(24).fill(0);
  const events = await db.loanEvents.where('type').anyOf('checkout', 'return').toArray();
  for (const e of events) histogram[dayjs(e.ts).hour()]++;
  return histogram;
}

export interface DonorReportRow {
  donorName: string;
  itemsDonated: number;
  itemsStillInUse: number;
}

export async function donorReport(db: NoolagamDB): Promise<DonorReportRow[]> {
  const items = await db.items.filter((i) => i.acquisitionSource === 'donation' && !!i.donorName).toArray();
  const byDonor = new Map<string, { donated: number; inUse: number }>();
  for (const item of items) {
    const entry = byDonor.get(item.donorName!) ?? { donated: 0, inUse: 0 };
    entry.donated++;
    if (item.status !== 'withdrawn' && item.status !== 'lost') entry.inUse++;
    byDonor.set(item.donorName!, entry);
  }
  return Array.from(byDonor.entries()).map(([donorName, v]) => ({ donorName, itemsDonated: v.donated, itemsStillInUse: v.inUse }));
}

export interface AnnualReport {
  year: number;
  collectionSize: number;
  totalLoans: number;
  activeMembers: number;
  itemsAdded: number;
  itemsLost: number;
  communityReach: number; // distinct members who borrowed at least once
}

/** The "no individual reader data" annual summary for a school/NGO board or funder. */
export async function buildAnnualReport(db: NoolagamDB, year: number): Promise<AnnualReport> {
  const start = dayjs(`${year}-01-01`).valueOf();
  const end = dayjs(`${year}-12-31`).endOf('day').valueOf();
  const [collectionSize, itemsAdded, itemsLost, activeMembers] = await Promise.all([
    db.biblios.filter((b) => !b.deletedAt).count(),
    db.items.filter((i) => i.createdAt >= start && i.createdAt <= end).count(),
    db.items.where('status').equals('lost').count(),
    db.members.where('status').equals('active').count(),
  ]);
  const loanEventsThisYear = await db.loanEvents.where('type').equals('checkout').and((e) => e.ts >= start && e.ts <= end).toArray();
  const distinctMembers = new Set(loanEventsThisYear.map((e) => e.memberId).filter(Boolean));
  return {
    year,
    collectionSize,
    totalLoans: loanEventsThisYear.length,
    activeMembers,
    itemsAdded,
    itemsLost,
    communityReach: distinctMembers.size,
  };
}
