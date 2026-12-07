import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../hooks/useSettings';
import { createStaffUser } from '../domain/auth';
import { promoteClasses } from '../domain/members';
import { seedDemoData } from '../demo/demoData';
import { runSync, SyncError } from '../domain/syncClient';
import type { ItemType, MemberType, StaffRole } from '../db/types';

const MEMBER_TYPES: MemberType[] = ['student', 'teacher', 'volunteer', 'community'];
const ITEM_TYPES: ItemType[] = ['standard', 'reference', 'short_loan', 'class_set'];
const LOAN_RULE_FIELDS = ['periodDays', 'maxRenewals', 'loanLimit'] as const;
const LOAN_RULE_FIELD_LABELS: Record<(typeof LOAN_RULE_FIELDS)[number], string> = {
  periodDays: 'Loan period (days)',
  maxRenewals: 'Max renewals',
  loanLimit: 'Max items out at once',
};

export function SettingsPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { currentStaff, can } = useAuth();
  const { settings, update } = useSettings();

  const staff = useLiveQuery(() => db.staff.toArray(), [db]);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('volunteer');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [newRecoveryCode, setNewRecoveryCode] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [promoteMapping, setPromoteMapping] = useState('Class 1:Class 2\nClass 2:Class 3');
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);

  async function handleSyncNow() {
    setSyncBusy(true);
    setSyncStatus(null);
    try {
      const result = await runSync(db);
      setSyncStatus(
        `Synced. Sent ${result.pushed.biblios + result.pushed.items + result.pushed.members} record(s), ${result.pushed.loanEvents} loan event(s). ` +
          `Received ${result.pulled.biblios + result.pulled.items + result.pulled.members} record(s), ${result.pulled.loanEvents} loan event(s).` +
          (result.pulled.conflicts ? ` ${result.pulled.conflicts} conflict(s) need review.` : ''),
      );
    } catch (err) {
      setSyncStatus(err instanceof SyncError ? err.message : 'Sync failed unexpectedly.');
    }
    setSyncBusy(false);
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    const { recoveryCode } = await createStaffUser(db, { name: newStaffName, role: newStaffRole, pin: newStaffPin });
    setNewRecoveryCode(recoveryCode);
    setNewStaffName('');
    setNewStaffPin('');
  }

  function handleLoanRuleChange(memberType: MemberType, itemType: ItemType, field: (typeof LOAN_RULE_FIELDS)[number], value: number) {
    const loanRules = {
      ...settings.loanRules,
      [memberType]: {
        ...settings.loanRules[memberType],
        [itemType]: { ...settings.loanRules[memberType][itemType], [field]: value },
      },
    };
    update({ loanRules });
  }

  async function handlePromote() {
    const mapping: Record<string, string | null> = {};
    for (const line of promoteMapping.split('\n')) {
      const [from, to] = line.split(':').map((s) => s.trim());
      if (from) mapping[from] = to || null;
    }
    const result = await promoteClasses(db, mapping, currentStaff?.id);
    alert(`Promoted ${result.promoted}, graduated ${result.graduated}.`);
  }

  async function handleClearAndReseed() {
    if (!confirm('This clears ALL data and reloads demo data. Continue?')) return;
    setDemoBusy(true);
    await Promise.all([db.biblios.clear(), db.items.clear(), db.members.clear(), db.loanEvents.clear(), db.loans.clear(), db.reservations.clear(), db.stocktakes.clear(), db.stocktakeScans.clear()]);
    await seedDemoData(db);
    setDemoBusy(false);
  }

  if (!can('change_settings')) {
    return <p>You don't have permission to view settings.</p>;
  }

  return (
    <div className="stack">
      <h1>{t('nav.settings')}</h1>

      <div className="card stack">
        <h2>Library details</h2>
        <div className="field">
          <label htmlFor="contactEmail">{t('setup.contactEmail')}</label>
          <input id="contactEmail" value={settings.contactEmail} onChange={(e) => update({ contactEmail: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="googleBooksApiKey">Google Books API key (optional)</label>
          <input id="googleBooksApiKey" value={settings.googleBooksApiKey ?? ''} onChange={(e) => update({ googleBooksApiKey: e.target.value || undefined })} />
        </div>
      </div>

      <div className="card stack">
        <h2>Lending rules</h2>
        <label>
          <input type="checkbox" checked={settings.finesEnabled} onChange={(e) => update({ finesEnabled: e.target.checked })} /> Enable fines (off by default)
        </label>
        <label>
          <input type="checkbox" checked={settings.blockCheckoutIfOverdue} onChange={(e) => update({ blockCheckoutIfOverdue: e.target.checked })} /> Block new loans if member has overdue items
        </label>
        <div className="field">
          <label htmlFor="retentionDays">Days to keep borrower linked to a returned loan</label>
          <input id="retentionDays" type="number" min={1} value={settings.retentionDays} onChange={(e) => update({ retentionDays: Number(e.target.value) })} />
        </div>
        {settings.finesEnabled && (
          <div className="row">
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor="fineAmountPerDay">Fine per day overdue</label>
              <input id="fineAmountPerDay" type="number" min={0} step="0.5" value={settings.fineAmountPerDay} onChange={(e) => update({ fineAmountPerDay: Number(e.target.value) })} />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor="fineGraceDays">Grace days before fines start</label>
              <input id="fineGraceDays" type="number" min={0} value={settings.fineGraceDays} onChange={(e) => update({ fineGraceDays: Number(e.target.value) })} />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label htmlFor="fineCapAmount">Maximum fine per loan</label>
              <input id="fineCapAmount" type="number" min={0} value={settings.fineCapAmount} onChange={(e) => update({ fineCapAmount: Number(e.target.value) })} />
            </div>
          </div>
        )}
        <div className="field">
          <label htmlFor="classificationScheme">Shelf classification scheme</label>
          <select id="classificationScheme" value={settings.classificationScheme} onChange={(e) => update({ classificationScheme: e.target.value as 'dewey_lite' | 'genre' })}>
            <option value="genre">By genre (simple, recommended for a small library)</option>
            <option value="dewey_lite">Simplified Dewey</option>
          </select>
        </div>
      </div>

      <div className="card stack">
        <h2>Loan rules</h2>
        <p style={{ fontSize: 13 }}>How long each kind of borrower may keep each kind of item, how many times they can renew, and how many they can have out at once.</p>
        {LOAN_RULE_FIELDS.map((field) => (
          <div key={field} className="stack">
            <strong style={{ fontSize: 13 }}>{LOAN_RULE_FIELD_LABELS[field]}</strong>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}></th>
                  {ITEM_TYPES.map((itemType) => (
                    <th key={itemType} style={{ textAlign: 'left', fontSize: 12 }}>
                      {itemType.replace('_', ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MEMBER_TYPES.map((memberType) => (
                  <tr key={memberType}>
                    <td style={{ fontSize: 12 }}>{memberType}</td>
                    {ITEM_TYPES.map((itemType) => (
                      <td key={itemType}>
                        <input
                          type="number"
                          min={0}
                          style={{ width: 64 }}
                          value={settings.loanRules[memberType][itemType][field]}
                          onChange={(e) => handleLoanRuleChange(memberType, itemType, field, Number(e.target.value))}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <div className="card stack">
        <h2>Sync server (optional)</h2>
        <p style={{ fontSize: 13 }}>Lets this device share its catalogue, members, and lending history with other devices through a server you run. Leave blank to keep this device fully offline and standalone.</p>
        <div className="field">
          <label htmlFor="syncServerUrl">Server URL</label>
          <input id="syncServerUrl" value={settings.syncServerUrl ?? ''} onChange={(e) => update({ syncServerUrl: e.target.value || undefined })} placeholder="https://your-server:8787" />
        </div>
        <div className="field">
          <label htmlFor="syncKey">Sync key (if your server requires one)</label>
          <input id="syncKey" type="password" value={settings.syncKey ?? ''} onChange={(e) => update({ syncKey: e.target.value || undefined })} />
        </div>
        <button type="button" className="secondary" disabled={syncBusy || !settings.syncServerUrl} onClick={handleSyncNow}>
          {syncBusy ? '…' : '🔄 Sync now'}
        </button>
        {syncStatus && <p role="status">{syncStatus}</p>}
      </div>

      <div className="card stack">
        <h2>Staff accounts</h2>
        <ul>
          {(staff ?? []).map((s) => (
            <li key={s.id}>
              {s.name} — {s.role} {!s.active && '(inactive)'}
            </li>
          ))}
        </ul>
        <form className="row" onSubmit={handleAddStaff}>
          <input placeholder="Name" value={newStaffName} onChange={(e) => setNewStaffName(e.target.value)} required />
          <select value={newStaffRole} onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}>
            <option value="librarian">Librarian</option>
            <option value="volunteer">Volunteer</option>
            <option value="teacher">Teacher</option>
            <option value="readonly">Read-only</option>
          </select>
          <input placeholder="PIN" type="password" inputMode="numeric" value={newStaffPin} onChange={(e) => setNewStaffPin(e.target.value)} required minLength={4} />
          <button type="submit" className="secondary">
            Add
          </button>
        </form>
        {newRecoveryCode && (
          <p>
            Recovery code (write it down, shown once): <strong>{newRecoveryCode}</strong>
          </p>
        )}
      </div>

      <div className="card stack">
        <h2>{t('members.promoteClasses')}</h2>
        <p style={{ fontSize: 13 }}>One mapping per line: "From:To". Leave "To" blank to graduate that class.</p>
        <textarea value={promoteMapping} onChange={(e) => setPromoteMapping(e.target.value)} rows={4} />
        <button type="button" className="secondary" onClick={handlePromote}>
          Run promotion
        </button>
      </div>

      <div className="card stack">
        <h2>Demo data</h2>
        <button type="button" className="danger" disabled={demoBusy} onClick={handleClearAndReseed}>
          Clear all data and reload demo data
        </button>
      </div>
    </div>
  );
}
