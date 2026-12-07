import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { checkCheckoutAllowed, checkout, LendingError, markDamaged, markLost, renew, returnItem, requestReservation } from '../domain/lending';
import { matchesQuery } from '../domain/text';
import type { Loan, Member } from '../db/types';

export function LendingPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { currentStaff } = useAuth();

  const [member, setMember] = useState<Member | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null);

  const activeLoans = useLiveQuery(
    (): Promise<Loan[]> => (member ? db.loans.where({ memberId: member.id, status: 'active' }).toArray() : Promise.resolve([])),
    [db, member],
  );
  const loanDetails = useLiveQuery(async () => {
    if (!activeLoans) return [];
    return Promise.all(
      activeLoans.map(async (loan) => {
        const item = await db.items.get(loan.itemId);
        const biblio = item ? await db.biblios.get(item.biblioId) : undefined;
        return { loan, item, title: biblio?.titleEn ?? biblio?.titleTa ?? '(unknown)' };
      }),
    );
  }, [activeLoans, db]);

  async function handleMemberScanned(code: string) {
    const found = await db.members.where('barcode').equals(code).first();
    if (!found) {
      setMessage({ kind: 'error', text: `No member found with barcode "${code}".` });
      return;
    }
    setMember(found);
    setMessage(null);
  }

  async function handleBookScanned(code: string) {
    const item = await db.items.where('barcode').equals(code).first();
    if (!item) {
      setMessage({ kind: 'error', text: `No item found with barcode "${code}".` });
      return;
    }

    // Return flow: if the item is currently on loan, scanning it again returns it,
    // regardless of which member card (if any) is active — matches "scan the book, the member is found automatically".
    if (item.status === 'on_loan') {
      const { wasOverdue, nextReservationMemberId } = await returnItem(db, { itemId: item.id, actorStaffId: currentStaff?.id });
      setMessage({
        kind: 'success',
        text: wasOverdue
          ? 'Returned (was overdue).'
          : nextReservationMemberId
            ? 'Returned — this copy is now reserved for the next member in the queue.'
            : 'Returned. Thank you!',
      });
      return;
    }

    if (!member) {
      setMessage({ kind: 'error', text: 'Scan a member card first.' });
      return;
    }

    const biblio = await db.biblios.get(item.biblioId);
    const check = await checkCheckoutAllowed(db, member, item);
    if (!check.ok) {
      setMessage({ kind: 'error', text: check.message ?? 'Cannot lend this item.' });
      return;
    }
    try {
      const loan = await checkout(db, { memberId: member.id, itemId: item.id, actorStaffId: currentStaff?.id });
      setMessage({ kind: 'success', text: `Lent "${biblio?.titleEn ?? biblio?.titleTa}" — due ${dayjs(loan.dueDate).format('D MMM YYYY')}.` });
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof LendingError ? err.message : 'Could not complete checkout.' });
    }
  }

  async function handleRenew(loanId: string) {
    try {
      await renew(db, { loanId, actorStaffId: currentStaff?.id });
      setMessage({ kind: 'success', text: 'Renewed.' });
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof LendingError ? err.message : 'Could not renew.' });
    }
  }

  async function handleReserve(biblioId: string) {
    if (!member) return;
    await requestReservation(db, { biblioId, memberId: member.id });
    setMessage({ kind: 'info', text: 'Reservation requested — the member will be notified when a copy returns.' });
  }

  return (
    <div className="stack">
      <h1>{t('nav.lending')}</h1>

      <div className="card stack">
        <h2>{t('lending.scanMemberCard')}</h2>
        <BarcodeScanner label={t('lending.scanMemberCard')} onDetected={handleMemberScanned} autoFocus />
        {member && (
          <div className="spread">
            <div>
              <strong>{member.name}</strong> {member.nameTa ? `(${member.nameTa})` : ''} — {t(`members.${member.memberType}`)}
              {member.classGroup ? ` · ${member.classGroup}` : ''}
            </div>
            <button type="button" className="ghost" onClick={() => setMember(null)}>
              {t('common.cancel')}
            </button>
          </div>
        )}
      </div>

      <div className="card stack">
        <h2>{t('lending.scanBookBarcode')}</h2>
        <BarcodeScanner label={t('lending.scanBookBarcode')} onDetected={handleBookScanned} />
      </div>

      {message && (
        <div
          role="status"
          className="card"
          style={{
            background: message.kind === 'success' ? '#e3f3e8' : message.kind === 'error' ? '#fbe4e4' : '#e9eefb',
          }}
        >
          {message.text}
        </div>
      )}

      {member && (
        <div className="card stack">
          <h2>{t('lending.currentLoans')}</h2>
          {(loanDetails ?? []).length === 0 && <p>No current loans.</p>}
          {(loanDetails ?? []).map(({ loan, title }) => {
            const overdue = loan.dueDate < Date.now();
            return (
              <div key={loan.id} className="spread" style={{ borderTop: '1px solid var(--color-border)', paddingTop: 8 }}>
                <div>
                  <strong>{title}</strong>
                  <div style={{ color: overdue ? 'var(--color-danger)' : 'var(--color-text-muted)', fontSize: 14 }}>
                    {t('lending.dueDate')}: {dayjs(loan.dueDate).format('D MMM YYYY')} {overdue ? '(overdue)' : ''}
                  </div>
                </div>
                <div className="row">
                  <button type="button" className="secondary" onClick={() => handleRenew(loan.id)}>
                    {t('lending.renew')}
                  </button>
                  <button type="button" className="ghost" onClick={() => markLost(db, { itemId: loan.itemId, actorStaffId: currentStaff?.id })}>
                    {t('lending.markLost')}
                  </button>
                  <button type="button" className="ghost" onClick={() => markDamaged(db, { itemId: loan.itemId, actorStaffId: currentStaff?.id })}>
                    {t('lending.markDamaged')}
                  </button>
                </div>
              </div>
            );
          })}
          <ReserveForUnavailable member={member} onReserve={handleReserve} />
        </div>
      )}
    </div>
  );
}

function ReserveForUnavailable({ member, onReserve }: { member: Member; onReserve: (biblioId: string) => void }) {
  const { t } = useTranslation();
  const db = useDb();
  const [query, setQuery] = useState('');
  const results = useLiveQuery(async () => {
    if (!query) return [];
    const biblios = await db.biblios.filter((b) => !b.deletedAt).toArray();
    return biblios.filter((b) => matchesQuery(b.searchTokens, query)).slice(0, 5);
  }, [db, query]);

  return (
    <div className="stack" style={{ borderTop: '1px solid var(--color-border)', paddingTop: 8 }}>
      <label htmlFor="reserveSearch">{t('lending.reserve')}</label>
      <input id="reserveSearch" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a title that's out…" />
      {(results ?? []).map((b) => (
        <div key={b.id} className="spread">
          <span>{b.titleEn ?? b.titleTa}</span>
          <button type="button" className="secondary" onClick={() => onReserve(b.id)}>
            {t('lending.reserve')} for {member.name}
          </button>
        </div>
      ))}
    </div>
  );
}
