import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { useDb } from '../context/DbContext';
import { compareTitles, matchesQuery } from '../domain/text';
import { APP_NAME } from '../config';
import '../i18n';

/**
 * The public catalogue: title, cover, availability, shelf location only —
 * no member data, no login. Safe to leave open on a shared tablet.
 */
export function OpacPage() {
  const { t } = useTranslation();
  const db = useDb();
  const [query, setQuery] = useState('');
  const [ageBand, setAgeBand] = useState('');

  const results = useLiveQuery(async () => {
    const biblios = await db.biblios.filter((b) => !b.deletedAt).toArray();
    const items = await db.items.filter((i) => !i.deletedAt).toArray();
    const byBiblio = new Map<string, typeof items>();
    for (const item of items) byBiblio.set(item.biblioId, [...(byBiblio.get(item.biblioId) ?? []), item]);

    let list = biblios;
    if (query) list = list.filter((b) => matchesQuery(b.searchTokens, query));
    if (ageBand) list = list.filter((b) => b.ageBand === ageBand);
    return [...list]
      .sort((a, b) => compareTitles(a.titleEn ?? a.titleTa, b.titleEn ?? b.titleTa))
      .slice(0, 100)
      .map((b) => {
        const copies = byBiblio.get(b.id) ?? [];
        return { biblio: b, available: copies.filter((c) => c.status === 'available').length, total: copies.length, shelf: copies[0]?.shelfLocation };
      });
  }, [db, query, ageBand]);

  return (
    <main className="page" style={{ maxWidth: 820 }}>
      <h1>
        📖 {APP_NAME} — {t('nav.opac')}
      </h1>
      <input
        aria-label={t('common.search')}
        placeholder={t('common.searchPlaceholder')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ fontSize: 20, padding: 16 }}
      />
      <div className="row" style={{ margin: '12px 0' }}>
        {['', 'early_reader', '6_8', '9_12', 'teens', 'adult'].map((band) => (
          <button key={band} type="button" className={ageBand === band ? 'secondary' : 'ghost'} onClick={() => setAgeBand(band)}>
            {band === '' ? 'All ages' : band.replace('_', '–')}
          </button>
        ))}
      </div>
      <div className="stack">
        {(results ?? []).map(({ biblio, available, total, shelf }) => (
          <div key={biblio.id} className="card spread">
            <div>
              <h3 style={{ margin: 0 }}>{biblio.titleEn ?? biblio.titleTa}</h3>
              {biblio.titleEn && biblio.titleTa && <div style={{ color: 'var(--color-text-muted)' }}>{biblio.titleTa}</div>}
              <div style={{ fontSize: 14 }}>{biblio.authors.join(', ')}</div>
              {shelf && <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>Shelf: {shelf}</div>}
            </div>
            <span className={`badge ${available > 0 ? 'available' : 'on_loan'}`}>
              {available}/{total} {t('common.copies')}
            </span>
          </div>
        ))}
        {results?.length === 0 && <p>{t('common.noResults')}</p>}
      </div>
    </main>
  );
}
