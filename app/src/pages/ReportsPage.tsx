import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { useDb } from '../context/DbContext';
import {
  acquisitionStats,
  buildAnnualReport,
  collectionBreakdown,
  donorReport,
  loansOverTime,
  mostPopularTitles,
  neverBorrowedItems,
  overdueCountsByClass,
} from '../domain/reports';

export function ReportsPage() {
  const { t } = useTranslation();
  const db = useDb();
  const since = Date.now() - 90 * 24 * 60 * 60 * 1000;

  const loanTrend = useLiveQuery(() => loansOverTime(db, 'day', since), [db]);
  const popular = useLiveQuery(() => mostPopularTitles(db, 10), [db]);
  const neverBorrowed = useLiveQuery(() => neverBorrowedItems(db), [db]);
  const overdueByClass = useLiveQuery(() => overdueCountsByClass(db), [db]);
  const breakdown = useLiveQuery(() => collectionBreakdown(db), [db]);
  const acquisitions = useLiveQuery(() => acquisitionStats(db, since), [db]);
  const donors = useLiveQuery(() => donorReport(db), [db]);
  const annual = useLiveQuery(() => buildAnnualReport(db, new Date().getFullYear()), [db]);

  const maxTrend = Math.max(1, ...(loanTrend ?? []).map((p) => p.count));

  return (
    <div className="stack">
      <h1>{t('nav.reports')}</h1>

      <div className="card">
        <h2>Loans per day (last 90 days)</h2>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 100, overflowX: 'auto' }}>
          {(loanTrend ?? []).map((p) => (
            <div key={p.period} title={`${p.period}: ${p.count}`} style={{ width: 6, background: 'var(--color-primary)', height: `${(p.count / maxTrend) * 100}%`, minHeight: 2 }} />
          ))}
        </div>
      </div>

      <div className="card">
        <h2>Most popular titles</h2>
        <ol>
          {(popular ?? []).map((p) => (
            <li key={p.biblioId}>
              {p.title} — {p.loanCount} loans
            </li>
          ))}
        </ol>
      </div>

      <div className="card">
        <h2>Never borrowed ({(neverBorrowed ?? []).length})</h2>
        <ul>
          {(neverBorrowed ?? []).slice(0, 15).map((i) => (
            <li key={i.itemId}>{i.title}</li>
          ))}
        </ul>
      </div>

      <div className="card">
        <h2>Overdue by class (aggregate — no names shown)</h2>
        <ul>
          {(overdueByClass ?? []).map((o) => (
            <li key={o.classGroup}>
              {o.classGroup}: {o.overdueCount}
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        <h2>Collection breakdown</h2>
        <p>Total: {breakdown?.total}</p>
        <p>By language: {Object.entries(breakdown?.byLanguage ?? {}).map(([k, v]) => `${k}: ${v}`).join(', ')}</p>
        <p>By age band: {Object.entries(breakdown?.byAgeBand ?? {}).map(([k, v]) => `${k}: ${v}`).join(', ')}</p>
      </div>

      <div className="card">
        <h2>Acquisitions (last 90 days)</h2>
        <p>
          Purchases: {acquisitions?.purchases} (₹{acquisitions?.totalSpend}) · Donations: {acquisitions?.donations}
        </p>
      </div>

      <div className="card">
        <h2>Donor report</h2>
        <ul>
          {(donors ?? []).map((d) => (
            <li key={d.donorName}>
              {d.donorName}: {d.itemsDonated} donated, {d.itemsStillInUse} still in use
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        <div className="spread">
          <h2>Annual report {annual?.year}</h2>
          <button type="button" className="secondary" onClick={() => window.print()}>
            {t('common.print')}
          </button>
        </div>
        <ul>
          <li>Collection size: {annual?.collectionSize}</li>
          <li>Total loans this year: {annual?.totalLoans}</li>
          <li>Active members: {annual?.activeMembers}</li>
          <li>Items added: {annual?.itemsAdded}</li>
          <li>Items lost: {annual?.itemsLost}</li>
          <li>Community reach (distinct borrowers): {annual?.communityReach}</li>
        </ul>
        <p style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>No individual reader data is included in this report.</p>
      </div>
    </div>
  );
}
