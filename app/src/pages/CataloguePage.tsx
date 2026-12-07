import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useDb } from '../context/DbContext';
import { compareTitles, matchesQuery } from '../domain/text';

export function CataloguePage() {
  const { t } = useTranslation();
  const db = useDb();
  const [query, setQuery] = useState('');

  const biblios = useLiveQuery(() => db.biblios.filter((b) => !b.deletedAt).toArray(), [db]);
  const itemCounts = useLiveQuery(async () => {
    const items = await db.items.filter((i) => !i.deletedAt).toArray();
    const map = new Map<string, { total: number; available: number }>();
    for (const item of items) {
      const entry = map.get(item.biblioId) ?? { total: 0, available: 0 };
      entry.total++;
      if (item.status === 'available') entry.available++;
      map.set(item.biblioId, entry);
    }
    return map;
  }, [db]);

  const filtered = useMemo(() => {
    if (!biblios) return [];
    const list = query ? biblios.filter((b) => matchesQuery(b.searchTokens, query)) : biblios;
    return [...list].sort((a, b) => compareTitles(a.titleEn ?? a.titleTa, b.titleEn ?? b.titleTa));
  }, [biblios, query]);

  return (
    <div className="stack">
      <div className="spread">
        <h1>{t('nav.catalogue')}</h1>
        <Link to="/catalogue/new" className="button primary">
          + {t('catalogue.addBook')}
        </Link>
      </div>

      <input
        aria-label={t('common.search')}
        placeholder={t('common.searchPlaceholder')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {filtered.length === 0 && biblios && <p>{t('common.noResults')}</p>}

      <div className="stack">
        {filtered.map((b) => {
          const counts = itemCounts?.get(b.id);
          return (
            <Link key={b.id} to={`/catalogue/${b.id}`} className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div className="spread">
                <div>
                  <h3 style={{ margin: 0 }}>{b.titleEn ?? b.titleTa}</h3>
                  {b.titleEn && b.titleTa && <div style={{ color: 'var(--color-text-muted)' }}>{b.titleTa}</div>}
                  <div style={{ color: 'var(--color-text-muted)', fontSize: 14 }}>{b.authors.join(', ')}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className={`badge ${counts && counts.available > 0 ? 'available' : 'on_loan'}`}>
                    {counts ? `${counts.available}/${counts.total} ${t('common.copies')}` : '—'}
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
