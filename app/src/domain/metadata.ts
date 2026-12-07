import type { NoolagamDB } from '../db/schema';
import type { MetadataCacheEntry, MetadataSource } from '../db/types';
import { OPEN_LIBRARY_RATE_LIMIT_PER_SEC } from '../config';
import { getSettings } from './settings';

export interface NormalizedMetadata {
  found: boolean;
  source: MetadataSource;
  titleEn?: string;
  authors?: string[];
  publisher?: string;
  year?: number;
  pages?: number;
  language?: string;
  coverUrl?: string;
  coverCredit?: string;
  isbn: string;
}

/** Minimal fetch contract so tests can inject a fake, and the browser's `fetch` can be used directly otherwise. */
export type Fetcher = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/**
 * A single-slot token-bucket throttle. Open Library asks identified clients
 * to stay at or under 3 req/s (1/s if anonymous); this keeps every call,
 * including bulk-import batches, under that ceiling regardless of caller.
 */
export class RateLimiter {
  private lastRequests: number[] = [];
  private maxPerSecond: number;

  constructor(maxPerSecond: number) {
    this.maxPerSecond = maxPerSecond;
  }

  async wait(): Promise<void> {
    const now = Date.now();
    this.lastRequests = this.lastRequests.filter((t) => now - t < 1000);
    if (this.lastRequests.length >= this.maxPerSecond) {
      const oldest = this.lastRequests[0];
      const delay = 1000 - (now - oldest) + 5;
      await new Promise((r) => setTimeout(r, Math.max(delay, 0)));
      return this.wait();
    }
    this.lastRequests.push(Date.now());
  }
}

const openLibraryLimiter = new RateLimiter(OPEN_LIBRARY_RATE_LIMIT_PER_SEC);

function normalizeIsbn(isbn: string): string {
  return isbn.replace(/[^0-9Xx]/g, '').toUpperCase();
}

async function lookupOpenLibrary(fetcher: Fetcher, isbn: string, contactEmail: string): Promise<NormalizedMetadata> {
  await openLibraryLimiter.wait();
  const userAgent = `Noolagam/1.0 (${contactEmail})`;
  const res = await fetcher(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&jscmd=data&format=json`, {
    headers: { 'User-Agent': userAgent },
  });
  if (!res.ok) return { found: false, source: 'open_library', isbn };
  const data = (await res.json()) as Record<string, any>;
  const entry = data[`ISBN:${isbn}`];
  if (!entry) return { found: false, source: 'open_library', isbn };
  return {
    found: true,
    source: 'open_library',
    isbn,
    titleEn: entry.title,
    authors: (entry.authors ?? []).map((a: { name: string }) => a.name),
    publisher: entry.publishers?.[0]?.name,
    year: entry.publish_date ? parseInt(String(entry.publish_date).replace(/\D/g, '').slice(0, 4), 10) || undefined : undefined,
    pages: entry.number_of_pages,
    coverUrl: entry.cover?.medium,
    coverCredit: 'Cover image via Open Library (openlibrary.org), used under its terms.',
  };
}

async function lookupGoogleBooks(fetcher: Fetcher, isbn: string, apiKey?: string): Promise<NormalizedMetadata> {
  const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}${apiKey ? `&key=${apiKey}` : ''}`;
  const res = await fetcher(url);
  if (!res.ok) return { found: false, source: 'google_books', isbn };
  const data = (await res.json()) as { totalItems: number; items?: Array<{ volumeInfo: Record<string, any> }> };
  if (!data.totalItems || !data.items?.length) return { found: false, source: 'google_books', isbn };
  const v = data.items[0].volumeInfo;
  return {
    found: true,
    source: 'google_books',
    isbn,
    titleEn: v.title,
    authors: v.authors,
    publisher: v.publisher,
    year: v.publishedDate ? parseInt(String(v.publishedDate).slice(0, 4), 10) || undefined : undefined,
    pages: v.pageCount,
    language: v.language,
    coverUrl: v.imageLinks?.thumbnail,
    coverCredit: 'Cover image via Google Books API, used under its terms.',
  };
}

export interface LookupOptions {
  fetcher: Fetcher;
}

/**
 * Looks up an ISBN in order: local permanent cache, then Open Library, then
 * Google Books. Every result (found or not) is cached forever so the same
 * ISBN is never re-fetched — required by both services' usage rules.
 */
export async function lookupIsbn(db: NoolagamDB, rawIsbn: string, options: LookupOptions): Promise<NormalizedMetadata> {
  const isbn = normalizeIsbn(rawIsbn);
  const cached = await db.metadataCache.get(isbn);
  if (cached) {
    return cached.found ? { ...(cached.raw as NormalizedMetadata) } : { found: false, source: cached.source, isbn };
  }

  const settings = await getSettings(db);
  let result = await lookupOpenLibrary(options.fetcher, isbn, settings.contactEmail);
  if (!result.found) {
    result = await lookupGoogleBooks(options.fetcher, isbn, settings.googleBooksApiKey);
  }

  const entry: MetadataCacheEntry = {
    isbn,
    source: result.source,
    found: result.found,
    raw: result,
    fetchedAt: Date.now(),
  };
  await db.metadataCache.put(entry);
  return result;
}

/**
 * Batched lookup for bulk import: processes sequentially through the shared
 * rate limiter so a 500-book import never bursts past the service's limits.
 */
export async function lookupIsbnBatch(
  db: NoolagamDB,
  isbns: string[],
  options: LookupOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<Map<string, NormalizedMetadata>> {
  const results = new Map<string, NormalizedMetadata>();
  for (let i = 0; i < isbns.length; i++) {
    const result = await lookupIsbn(db, isbns[i], options);
    results.set(normalizeIsbn(isbns[i]), result);
    onProgress?.(i + 1, isbns.length);
  }
  return results;
}

export const browserFetcher: Fetcher = (url, init) => fetch(url, init);
