import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useDb } from '../context/DbContext';
import { compareTitles, matchesQuery } from '../domain/text';

export function MembersPage() {
  const { t } = useTranslation();
  const db = useDb();
  const [query, setQuery] = useState('');

  const members = useLiveQuery(() => db.members.filter((m) => !m.deletedAt).toArray(), [db]);

  const filtered = useMemo(() => {
    if (!members) return [];
    const list = query ? members.filter((m) => matchesQuery(m.searchTokens, query)) : members;
    return [...list].sort((a, b) => compareTitles(a.name, b.name));
  }, [members, query]);

  return (
    <div className="stack">
      <div className="spread">
        <h1>{t('nav.members')}</h1>
        <Link to="/members/new" className="button primary">
          + {t('members.addMember')}
        </Link>
      </div>

      <input aria-label={t('common.search')} placeholder={t('common.searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />

      {filtered.length === 0 && members && <p>{t('common.noResults')}</p>}

      <div className="stack">
        {filtered.map((m) => (
          <Link key={m.id} to={`/members/${m.id}/edit`} className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="spread">
              <div>
                <strong>{m.name}</strong> {m.nameTa && <span style={{ color: 'var(--color-text-muted)' }}>({m.nameTa})</span>}
                <div style={{ fontSize: 14, color: 'var(--color-text-muted)' }}>
                  {t(`members.${m.memberType}`)} {m.classGroup ? `· ${m.classGroup}` : ''} · {m.barcode}
                </div>
              </div>
              <span className="badge" style={{ background: m.status === 'active' ? '#e3f3e8' : '#ececec' }}>
                {t(`members.${m.status}`)}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
