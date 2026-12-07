import type { DatabaseSync } from 'node:sqlite';
import { recordsSince } from './store.ts';
import { matchesQuery } from './search.ts';
import type { BiblioRecord, Item } from '../../app/src/db/types.ts';

export interface OpacResult {
  biblioId: string;
  titleEn?: string;
  titleTa?: string;
  authors: string[];
  language: string;
  ageBand?: string;
  availableCopies: number;
  totalCopies: number;
  shelfLocations: string[];
}

/**
 * Public, read-only catalogue search for the kiosk/OPAC page. Deliberately
 * exposes no member data — only title, availability, and shelf location.
 */
export function searchOpac(db: DatabaseSync, query: string): OpacResult[] {
  const biblios = recordsSince(db, 'biblios', 0) as unknown as BiblioRecord[];
  const items = recordsSince(db, 'items', 0) as unknown as Item[];
  const itemsByBiblio = new Map<string, Item[]>();
  for (const item of items) {
    if (item.deletedAt) continue;
    const list = itemsByBiblio.get(item.biblioId) ?? [];
    list.push(item);
    itemsByBiblio.set(item.biblioId, list);
  }

  const results: OpacResult[] = [];
  for (const biblio of biblios) {
    if (biblio.deletedAt) continue;
    if (query && !matchesQuery(biblio.searchTokens ?? [], query)) continue;
    const copies = itemsByBiblio.get(biblio.id) ?? [];
    results.push({
      biblioId: biblio.id,
      titleEn: biblio.titleEn,
      titleTa: biblio.titleTa,
      authors: biblio.authors ?? [],
      language: biblio.language,
      ageBand: biblio.ageBand,
      availableCopies: copies.filter((c) => c.status === 'available').length,
      totalCopies: copies.length,
      shelfLocations: Array.from(new Set(copies.map((c) => c.shelfLocation).filter(Boolean))) as string[],
    });
  }
  return results;
}
