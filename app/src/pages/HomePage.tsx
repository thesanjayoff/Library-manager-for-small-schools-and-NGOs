import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';
import { useDb } from '../context/DbContext';
import { isBackupOverdue } from '../domain/backup';

export function HomePage() {
  const { t } = useTranslation();
  const db = useDb();

  const stats = useLiveQuery(async () => {
    const now = Date.now();
    const endOfToday = dayjs(now).endOf('day').valueOf();
    const [totalBooks, totalMembers, activeLoans, backupOverdue] = await Promise.all([
      db.biblios.filter((b) => !b.deletedAt).count(),
      db.members.where('status').equals('active').count(),
      db.loans.where('status').equals('active').toArray(),
      isBackupOverdue(db, 2),
    ]);
    const dueToday = activeLoans.filter((l) => l.dueDate <= endOfToday && l.dueDate >= dayjs(now).startOf('day').valueOf()).length;
    const overdue = activeLoans.filter((l) => l.dueDate < now).length;
    return { totalBooks, totalMembers, booksOut: activeLoans.length, dueToday, overdue, backupOverdue };
  }, [db]);

  return (
    <div className="stack">
      <h1>{t('home.welcome')}</h1>

      {stats?.backupOverdue && (
        <div className="card" style={{ background: '#fdeede', borderColor: 'var(--color-accent)' }}>
          <p style={{ margin: 0 }}>
            ⚠️ {t('home.backupWarning')} <Link to="/backup">{t('nav.backup')} →</Link>
          </p>
        </div>
      )}

      <div className="row" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 16 }}>
        <StatCard label={t('home.totalBooks')} value={stats?.totalBooks} />
        <StatCard label={t('home.totalMembers')} value={stats?.totalMembers} />
        <StatCard label={t('home.booksOut')} value={stats?.booksOut} />
        <StatCard label={t('home.dueToday')} value={stats?.dueToday} />
        <StatCard label={t('home.overdue')} value={stats?.overdue} highlight={!!stats?.overdue} />
      </div>

      <div className="card">
        <h2>{t('home.quickLend')}</h2>
        <Link to="/lending" className="button primary">
          {t('nav.lending')} →
        </Link>
      </div>
    </div>
  );
}

function StatCard({ label, value, highlight }: { label: string; value: number | undefined; highlight?: boolean }) {
  return (
    <div className="card" style={{ textAlign: 'center', borderColor: highlight ? 'var(--color-danger)' : undefined }}>
      <div style={{ fontSize: 36, fontWeight: 700, color: highlight ? 'var(--color-danger)' : 'var(--color-primary)' }}>{value ?? '…'}</div>
      <div style={{ color: 'var(--color-text-muted)' }}>{label}</div>
    </div>
  );
}
