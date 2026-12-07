import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useDb } from '../context/DbContext';
import { useAuth } from '../context/AuthContext';
import { createStaffUser } from '../domain/auth';
import { saveSettings } from '../domain/settings';
import { seedDemoData, type DemoProgress } from '../demo/demoData';
import { APP_NAME } from '../config';

type Step = 'welcome' | 'library' | 'staff' | 'recovery' | 'demo' | 'done';

export function SetupWizardPage() {
  const { t } = useTranslation();
  const db = useDb();
  const { login } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('welcome');
  const [libraryName, setLibraryName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [staffName, setStaffName] = useState('');
  const [pin, setPin] = useState('');
  const [staffId, setStaffId] = useState<string | null>(null);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [progress, setProgress] = useState<DemoProgress | null>(null);
  const [busy, setBusy] = useState(false);

  async function finishLibraryStep() {
    await saveSettings(db, { contactEmail: contactEmail || undefined });
    setStep('staff');
  }

  async function finishStaffStep() {
    if (pin.length < 4) return;
    const { user, recoveryCode: code } = await createStaffUser(db, { name: staffName || 'Librarian', role: 'librarian', pin });
    setStaffId(user.id);
    setRecoveryCode(code);
    setStep('recovery');
  }

  async function finishRecoveryStep() {
    setStep('demo');
  }

  async function loadDemoAndFinish(withDemo: boolean) {
    setBusy(true);
    if (withDemo) {
      await seedDemoData(db, (p) => setProgress(p));
    }
    await saveSettings(db, { setupCompletedAt: Date.now() });
    if (staffId) await login(staffId, pin);
    setBusy(false);
    setStep('done');
    setTimeout(() => navigate('/'), 600);
  }

  return (
    <main className="page" style={{ maxWidth: 560 }}>
      <h1>{t('setup.title')}</h1>

      {step === 'welcome' && (
        <div className="card stack">
          <p>
            {t('app.name')} — {t('app.tagline')}
          </p>
          <p>This short setup takes about 5 minutes. You can change anything later in Settings.</p>
          <button type="button" className="primary" onClick={() => setStep('library')}>
            {t('common.next')}
          </button>
        </div>
      )}

      {step === 'library' && (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            finishLibraryStep();
          }}
        >
          <div className="field">
            <label htmlFor="libraryName">{t('setup.libraryName')}</label>
            <input id="libraryName" value={libraryName} onChange={(e) => setLibraryName(e.target.value)} placeholder="e.g. Green Valley School Library" />
          </div>
          <div className="field">
            <label htmlFor="contactEmail">{t('setup.contactEmail')}</label>
            <input id="contactEmail" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="library@school.org" />
          </div>
          <button type="submit" className="primary">
            {t('common.next')}
          </button>
        </form>
      )}

      {step === 'staff' && (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            finishStaffStep();
          }}
        >
          <h2>{t('setup.createStaffAccount')}</h2>
          <div className="field">
            <label htmlFor="staffName">{t('setup.staffName')}</label>
            <input id="staffName" value={staffName} onChange={(e) => setStaffName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="pin">{t('setup.choosePin')}</label>
            <input id="pin" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value)} required />
          </div>
          <button type="submit" className="primary">
            {t('common.next')}
          </button>
        </form>
      )}

      {step === 'recovery' && (
        <div className="card stack">
          <h2>{t('setup.recoveryCodeTitle')}</h2>
          <p>{t('setup.recoveryCodeBody')}</p>
          <p style={{ fontSize: 28, fontWeight: 700, letterSpacing: 4, textAlign: 'center' }}>{recoveryCode}</p>
          <button type="button" className="primary" onClick={finishRecoveryStep}>
            {t('common.next')}
          </button>
        </div>
      )}

      {step === 'demo' && (
        <div className="card stack">
          <h2>{t('setup.loadDemoData')}</h2>
          <p>Loads ~400 sample books, 150 members, and a month of lending history so you can try everything right away. You can clear it later from Settings.</p>
          {busy && progress && (
            <p>
              {progress.stage}… {progress.done}/{progress.total}
            </p>
          )}
          <div className="row">
            <button type="button" className="primary" disabled={busy} onClick={() => loadDemoAndFinish(true)}>
              {t('setup.loadDemoData')}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => loadDemoAndFinish(false)}>
              Start with an empty library
            </button>
          </div>
        </div>
      )}

      {step === 'done' && (
        <div className="card stack">
          <h2>{APP_NAME} is ready!</h2>
          <p>{t('common.loading')}</p>
        </div>
      )}
    </main>
  );
}
