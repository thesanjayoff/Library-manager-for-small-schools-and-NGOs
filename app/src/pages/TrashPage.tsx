import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import { restoreBiblio, restoreItem } from '../domain/catalogue';
import { restoreMember } from '../domain/members';

export function TrashPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { currentStaff } = useAuth();

  const deletedBiblios = useLiveQuery(() => db.biblios.filter((b) => !!b.deletedAt).toArray(), [db]);
  const deletedItems = useLiveQuery(() => db.items.filter((i) => !!i.deletedAt).toArray(), [db]);
  const deletedMembers = useLiveQuery(() => db.members.filter((m) => !!m.deletedAt).toArray(), [db]);

  return (
    <div className="stack">
      <h1>{t('nav.trash')}</h1>
      <p>Deleted records stay here until you restore or permanently clear them. Nothing is lost by accident.</p>

      <div className="card">
        <h2>Books ({(deletedBiblios ?? []).length})</h2>
        {(deletedBiblios ?? []).map((b) => (
          <div key={b.id} className="spread" style={{ borderTop: '1px solid var(--color-border)', padding: '6px 0' }}>
            <span>{b.titleEn ?? b.titleTa}</span>
            <button type="button" className="secondary" onClick={() => restoreBiblio(db, b.id, currentStaff?.id)}>
              {t('common.restore')}
            </button>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Items ({(deletedItems ?? []).length})</h2>
        {(deletedItems ?? []).map((i) => (
          <div key={i.id} className="spread" style={{ borderTop: '1px solid var(--color-border)', padding: '6px 0' }}>
            <span>{i.barcode}</span>
            <button type="button" className="secondary" onClick={() => restoreItem(db, i.id, currentStaff?.id)}>
              {t('common.restore')}
            </button>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Members ({(deletedMembers ?? []).length})</h2>
        {(deletedMembers ?? []).map((m) => (
          <div key={m.id} className="spread" style={{ borderTop: '1px solid var(--color-border)', padding: '6px 0' }}>
            <span>{m.name}</span>
            <button type="button" className="secondary" onClick={() => restoreMember(db, m.id, currentStaff?.id)}>
              {t('common.restore')}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
