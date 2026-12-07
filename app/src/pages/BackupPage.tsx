import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import { backupSizeBytes, exportBackup, isBackupOverdue, recordAutoBackup, restoreBackup, type BackupBundle } from '../domain/backup';
import { decryptJson, encryptJson, isEncryptedPayload } from '../domain/encryption';
import { APP_NAME } from '../config';

export function BackupPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { currentStaff } = useAuth();
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [restorePassword, setRestorePassword] = useState('');

  const backupLog = useLiveQuery(() => db.backupLog.orderBy('ts').reverse().limit(10).toArray(), [db]);
  const overdue = useLiveQuery(() => isBackupOverdue(db, 2), [db]);

  async function handleExport() {
    setBusy(true);
    const bundle = await exportBackup(db, APP_NAME);
    await recordAutoBackup(db, bundle, 'manual');
    const plaintext = JSON.stringify(bundle);
    const fileContents = password ? JSON.stringify(await encryptJson(plaintext, password)) : plaintext;
    const blob = new Blob([fileContents], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `noolagam-backup-${dayjs().format('YYYY-MM-DD-HHmm')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus(`Backup saved (${(backupSizeBytes(bundle) / 1024).toFixed(0)} KB)${password ? ', password-protected' : ''}.`);
    setBusy(false);
  }

  async function handleRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!confirm('Restoring will replace all current data with the backup. Continue?')) {
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const bundle: BackupBundle = isEncryptedPayload(parsed) ? JSON.parse(await decryptJson(parsed, restorePassword)) : parsed;
      const result = await restoreBackup(db, bundle, currentStaff?.id);
      setStatus(`Restored ${result.tablesRestored.length} tables: ${JSON.stringify(result.recordCounts)}`);
    } catch (err) {
      setStatus(`Restore failed: ${(err as Error).message}`);
    }
    setBusy(false);
    if (fileInput.current) fileInput.current.value = '';
  }

  return (
    <div className="stack">
      <h1>{t('nav.backup')}</h1>

      {overdue && (
        <div className="card" style={{ background: '#fdeede' }}>
          ⚠️ {t('home.backupWarning')}
        </div>
      )}

      <div className="card stack">
        <h2>Back up now</h2>
        <p>Saves everything — catalogue, members, loan history, settings — to a single file you choose where to keep.</p>
        <div className="field">
          <label htmlFor="backupPassword">Optional password (protects the file if it leaves this device)</label>
          <input id="backupPassword" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Leave blank for no password" />
        </div>
        <button type="button" className="primary" disabled={busy} onClick={handleExport}>
          💾 Export backup
        </button>
      </div>

      <div className="card stack">
        <h2>Restore from a backup</h2>
        <p>Replaces all current data with the backup file's data. Use this after a crash, a lost device, or to move to a new device.</p>
        <div className="field">
          <label htmlFor="restorePassword">Password (only if this backup was password-protected)</label>
          <input id="restorePassword" type="password" value={restorePassword} onChange={(e) => setRestorePassword(e.target.value)} />
        </div>
        <input ref={fileInput} type="file" accept=".json" onChange={handleRestoreFile} disabled={busy} />
      </div>

      {status && <p role="status">{status}</p>}

      <div className="card">
        <h2>Recent backups</h2>
        <ul>
          {(backupLog ?? []).map((b) => (
            <li key={b.id}>
              {dayjs(b.ts).format('D MMM YYYY, h:mm a')} — {b.type} — {(b.sizeBytes / 1024).toFixed(0)} KB
            </li>
          ))}
        </ul>
        {(backupLog ?? []).length === 0 && <p>No backups yet.</p>}
      </div>
    </div>
  );
}
