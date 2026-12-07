import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import { useDb } from '../context/DbContext';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { compareTitles, matchesQuery } from '../domain/text';
import { APP_NAME } from '../config';
import '../i18n';

/**
 * A shared-tablet kiosk: students can search the catalogue and see only
 * their *own* current loans after scanning their own card — no staff
 * functions, no access to anyone else's data, no login beyond the scan.
 */
export function KioskPage() {
  const { t } = useTranslation();
  const db = useDb();
  const [query, setQuery] = useState('');
  const [memberId, setMemberId] = useState<string | null>(null);
  const [memberName, setMemberName] = useState('');
  const [scanError, setScanError] = useState('');

  const results = useLiveQuery(async () => {
    if (!query) return [];
    const biblios = await db.biblios.filter((b) => !b.deletedAt).toArray();
    return [...biblios.filter((b) => matchesQuery(b.searchTokens, query))].sort((a, b) => compareTitles(a.titleEn ?? a.titleTa, b.titleEn ?? b.titleTa)).slice(0, 30);
  }, [db, query]);

  const myLoans = useLiveQuery(async () => {
    if (!memberId) return [];
    const loans = await db.loans.where({ memberId, status: 'active' }).toArray();
    return Promise.all(
      loans.map(async (loan) => {
        const item = await db.items.get(loan.itemId);
        const biblio = item ? await db.biblios.get(item.biblioId) : undefined;
        return { loan, title: biblio?.titleEn ?? biblio?.titleTa ?? '(unknown)' };
      }),
    );
  }, [db, memberId]);

  async function handleCardScanned(barcode: string) {
    const member = await db.members.where('barcode').equals(barcode).first();
    if (!member) {
      setScanError('Card not recognized.');
      return;
    }
    setMemberId(member.id);
    setMemberName(member.name);
    setScanError('');
  }

  return (
    <main className="page" style={{ maxWidth: 820 }}>
      <h1>
        📖 {APP_NAME} — {t('nav.kiosk')}
      </h1>

      <div className="card stack">
        <h2>Find a book</h2>
        <input placeholder={t('common.searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} style={{ fontSize: 20, padding: 16 }} />
        {(results ?? []).map((b) => (
          <div key={b.id} className="card">
            <strong>{b.titleEn ?? b.titleTa}</strong> — {b.authors.join(', ')}
            {b.shelfLocation && <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>Shelf: {b.shelfLocation}</div>}
          </div>
        ))}
      </div>

      <div className="card stack">
        <h2>My loans</h2>
        {!memberId ? (
          <>
            <p>Scan your library card to see your own current loans.</p>
            <BarcodeScanner label="Scan your card" onDetected={handleCardScanned} />
            {scanError && <p role="alert">{scanError}</p>}
          </>
        ) : (
          <>
            <div className="spread">
              <strong>Hi, {memberName}!</strong>
              <button type="button" className="ghost" onClick={() => setMemberId(null)}>
                {t('common.close')}
              </button>
            </div>
            {(myLoans ?? []).length === 0 && <p>You have no books out right now.</p>}
            {(myLoans ?? []).map(({ loan, title }) => (
              <div key={loan.id} className="row">
                <span>{title}</span>
                <span style={{ color: loan.dueDate < Date.now() ? 'var(--color-danger)' : 'var(--color-text-muted)' }}>
                  due {dayjs(loan.dueDate).format('D MMM')}
                </span>
              </div>
            ))}
          </>
        )}
      </div>
    </main>
  );
}
