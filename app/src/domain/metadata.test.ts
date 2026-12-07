import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { lookupIsbn, lookupIsbnBatch, RateLimiter, type Fetcher } from './metadata';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-metadata-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

// Recorded fixtures standing in for real API responses, so tests never hit the network.
const OPEN_LIBRARY_FIXTURE_FOUND = {
  'ISBN:9780143039433': {
    title: 'Pride and Prejudice',
    authors: [{ name: 'Jane Austen' }],
    publishers: [{ name: 'Penguin' }],
    publish_date: '2003',
    number_of_pages: 352,
    cover: { medium: 'https://covers.openlibrary.org/b/id/1-M.jpg' },
  },
};

function fetcherReturning(bodiesByUrlSubstring: Array<[string, unknown, boolean?]>): Fetcher {
  const calls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    calls.push(url);
    const match = bodiesByUrlSubstring.find(([substr]) => url.includes(substr));
    if (!match) return { ok: false, status: 404, json: async () => ({}) };
    const [, body, ok = true] = match;
    return { ok, status: ok ? 200 : 404, json: async () => body };
  };
  (fetcher as unknown as { calls: string[] }).calls = calls;
  return fetcher;
}

describe('lookupIsbn', () => {
  it('returns Open Library data when found there', async () => {
    const fetcher = fetcherReturning([['openlibrary.org', OPEN_LIBRARY_FIXTURE_FOUND]]);
    const result = await lookupIsbn(db, '978-0-14-303943-3', { fetcher });
    expect(result.found).toBe(true);
    expect(result.source).toBe('open_library');
    expect(result.titleEn).toBe('Pride and Prejudice');
    expect(result.authors).toEqual(['Jane Austen']);
  });

  it('falls back to Google Books when Open Library has no match', async () => {
    const fetcher = fetcherReturning([
      ['openlibrary.org', {}],
      ['googleapis.com', { totalItems: 1, items: [{ volumeInfo: { title: 'Fallback Title', authors: ['Someone'] } }] }],
    ]);
    const result = await lookupIsbn(db, '9999999999999', { fetcher });
    expect(result.found).toBe(true);
    expect(result.source).toBe('google_books');
    expect(result.titleEn).toBe('Fallback Title');
  });

  it('reports not-found when neither source has the ISBN', async () => {
    const fetcher = fetcherReturning([
      ['openlibrary.org', {}],
      ['googleapis.com', { totalItems: 0 }],
    ]);
    const result = await lookupIsbn(db, '0000000000000', { fetcher });
    expect(result.found).toBe(false);
  });

  it('caches every result permanently and never re-fetches the same ISBN', async () => {
    let fetchCount = 0;
    const fetcher: Fetcher = async (url) => {
      fetchCount++;
      if (url.includes('openlibrary.org')) return { ok: true, status: 200, json: async () => OPEN_LIBRARY_FIXTURE_FOUND };
      return { ok: true, status: 200, json: async () => ({}) };
    };
    await lookupIsbn(db, '9780143039433', { fetcher });
    await lookupIsbn(db, '9780143039433', { fetcher });
    await lookupIsbn(db, '9780143039433', { fetcher });
    expect(fetchCount).toBe(1); // only the first call hit the network

    const cached = await db.metadataCache.get('9780143039433');
    expect(cached?.found).toBe(true);
  });

  it('caches not-found results too, so a missing ISBN is not retried forever', async () => {
    let fetchCount = 0;
    const fetcher: Fetcher = async () => {
      fetchCount++;
      return { ok: true, status: 200, json: async () => ({}) };
    };
    await lookupIsbn(db, '1111111111111', { fetcher });
    await lookupIsbn(db, '1111111111111', { fetcher });
    // First call tries Open Library then Google Books (2 fetches); the second
    // call is served entirely from the permanent not-found cache (0 fetches).
    expect(fetchCount).toBe(2);
  });
});

describe('lookupIsbnBatch', () => {
  it('looks up a batch sequentially and reports progress', async () => {
    const fetcher = fetcherReturning([['openlibrary.org', OPEN_LIBRARY_FIXTURE_FOUND]]);
    const progressCalls: Array<[number, number]> = [];
    const results = await lookupIsbnBatch(db, ['9780143039433', '0000000000001'], { fetcher }, (done, total) => progressCalls.push([done, total]));
    expect(results.size).toBe(2);
    expect(progressCalls).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });
});

describe('RateLimiter', () => {
  it('allows bursts up to the limit, then spaces out further calls', async () => {
    vi.useFakeTimers();
    const limiter = new RateLimiter(2);
    const order: number[] = [];
    const p1 = limiter.wait().then(() => order.push(1));
    const p2 = limiter.wait().then(() => order.push(2));
    const p3 = limiter.wait().then(() => order.push(3));
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual([1, 2]); // first two are immediate (within the 1s window)
    await vi.advanceTimersByTimeAsync(1100);
    await Promise.all([p1, p2, p3]);
    expect(order).toEqual([1, 2, 3]);
    vi.useRealTimers();
  });
});
