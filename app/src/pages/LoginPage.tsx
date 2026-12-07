import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import { APP_NAME } from '../config';

export function LoginPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { login } = useAuth();
  const staff = useLiveQuery(() => db.staff.toArray(), [db]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const activeStaff = (staff ?? []).filter((s) => s.active);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const target = selectedId || activeStaff[0]?.id;
    if (!target) return;
    const ok = await login(target, pin);
    if (!ok) setError('Incorrect PIN. Try again.');
    else setError('');
  }

  return (
    <main className="page" style={{ maxWidth: 420 }}>
      <h1>{APP_NAME}</h1>
      <form className="card stack" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="staffSelect">Who are you?</label>
          <select id="staffSelect" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
            <option value="">Select your name</option>
            {activeStaff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.role})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pin">PIN</label>
          <input id="pin" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
        </div>
        {error && <p style={{ color: 'var(--color-danger)' }}>{error}</p>}
        <button type="submit" className="primary">
          {t('common.confirm')}
        </button>
      </form>
    </main>
  );
}
