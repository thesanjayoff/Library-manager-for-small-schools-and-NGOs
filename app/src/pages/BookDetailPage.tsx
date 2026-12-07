import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import { addItem, nextAccessionNumber, softDeleteBiblio } from '../domain/catalogue';
import { BarcodeScanner } from '../components/BarcodeScanner';

export function BookDetailPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { currentStaff, can } = useAuth();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [addingCopy, setAddingCopy] = useState(false);

  const biblio = useLiveQuery(() => (id ? db.biblios.get(id) : undefined), [db, id]);
  const items = useLiveQuery(() => (id ? db.items.where('biblioId').equals(id).filter((i) => !i.deletedAt).toArray() : []), [db, id]);

  if (!biblio) return <p>{t('common.loading')}</p>;
  const b = biblio; // narrowed to non-optional, safe to capture in the closures below

  async function handleAddCopy(barcode: string) {
    const accessionNumber = await nextAccessionNumber(db);
    await addItem(db, { biblioId: b.id, barcode, accessionNumber, shelfLocation: b.shelfLocation, acquisitionSource: 'purchase', status: 'available', itemType: 'standard' }, currentStaff?.id);
    setAddingCopy(false);
  }

  async function handleDelete() {
    if (!confirm('Delete this book? It can be restored from Trash.')) return;
    await softDeleteBiblio(db, b.id, currentStaff?.id);
    navigate('/catalogue');
  }

  return (
    <div className="stack">
      <div className="spread">
        <div>
          <h1>{biblio.titleEn ?? biblio.titleTa}</h1>
          {biblio.titleEn && biblio.titleTa && <h2 style={{ color: 'var(--color-text-muted)', fontWeight: 400 }}>{biblio.titleTa}</h2>}
        </div>
        <div className="row">
          <Link to={`/catalogue/${biblio.id}/edit`} className="button secondary">
            {t('common.edit')}
          </Link>
          {can('delete_records') && (
            <button type="button" className="danger" onClick={handleDelete}>
              {t('common.delete')}
            </button>
          )}
        </div>
      </div>

      <div className="card stack">
        <div className="row">
          <strong>{t('catalogue.authors')}:</strong> {biblio.authors.join(', ') || '—'}
        </div>
        <div className="row">
          <strong>{t('catalogue.publisher')}:</strong> {biblio.publisher ?? '—'} {biblio.year ? `(${biblio.year})` : ''}
        </div>
        <div className="row">
          <strong>{t('catalogue.isbn')}:</strong> {biblio.isbn ?? biblio.internalCode ?? '—'}
        </div>
        {biblio.subjects.length > 0 && (
          <div className="row">
            <strong>{t('catalogue.subjects')}:</strong> {biblio.subjects.join(', ')}
          </div>
        )}
      </div>

      <div className="card stack">
        <div className="spread">
          <h2>{t('catalogue.whereIsThisBook')} — {t('common.copies')}</h2>
          <button type="button" className="secondary" onClick={() => setAddingCopy((v) => !v)}>
            + {t('catalogue.addCopy')}
          </button>
        </div>
        {addingCopy && <BarcodeScanner label={t('catalogue.barcode')} onDetected={handleAddCopy} autoFocus />}
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left' }}>
              <th>{t('catalogue.barcode')}</th>
              <th>{t('catalogue.shelfLocation')}</th>
              <th>{t('common.available')}</th>
            </tr>
          </thead>
          <tbody>
            {(items ?? []).map((item) => (
              <tr key={item.id} style={{ borderTop: '1px solid var(--color-border)' }}>
                <td style={{ padding: '8px 0' }}>{item.barcode}</td>
                <td>{item.shelfLocation ?? '—'}</td>
                <td>
                  <span className={`badge ${item.status}`}>{t(`common.${item.status === 'on_loan' ? 'onLoan' : item.status}`)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items && items.length > 0 && items.every((i) => i.status !== 'available') && (
          <p style={{ color: 'var(--color-text-muted)' }}>
            All copies are currently unavailable. Go to {t('nav.lending')} to reserve this title for a waiting member.
          </p>
        )}
      </div>
    </div>
  );
}
