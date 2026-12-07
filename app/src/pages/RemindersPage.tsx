import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import { useDb } from '../context/DbContext';
import { buildOverdueSlips, buildReminderMessage, buildWhatsAppLink, buildSmsLink, dueSoonAndOverdue, type ReminderLanguage } from '../domain/reminders';
import { APP_NAME } from '../config';

export function RemindersPage() {
  const { t, i18n } = useTranslation();
  const db = useDb();
  const [windowDays, setWindowDays] = useState(7);

  const groups = useLiveQuery(() => dueSoonAndOverdue(db, windowDays), [db, windowDays]);
  const slips = useLiveQuery(() => buildOverdueSlips(db), [db]);

  const language: ReminderLanguage = i18n.language === 'ta' ? 'ta' : 'en';

  return (
    <div className="stack">
      <h1>{t('nav.reminders')}</h1>

      <div className="row">
        <label htmlFor="windowDays">Show items due within</label>
        <select id="windowDays" value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>
          <option value={3}>3 days</option>
          <option value={7}>7 days</option>
          <option value={14}>14 days</option>
        </select>
      </div>

      {(groups ?? []).map((group) => (
        <div key={group.classGroup} className="card stack">
          <h2>{group.classGroup}</h2>
          {group.items.map((item) => {
            const message = buildReminderMessage(
              { memberName: item.memberName, title: item.title, dueDate: item.dueDate, daysOverdue: item.daysOverdue, libraryName: APP_NAME },
              language,
            );
            return (
              <div key={item.loanId} className="spread" style={{ borderTop: '1px solid var(--color-border)', paddingTop: 8 }}>
                <div>
                  <strong>{item.memberName}</strong> — {item.title}
                  <div style={{ fontSize: 13, color: item.daysOverdue > 0 ? 'var(--color-danger)' : 'var(--color-text-muted)' }}>
                    {t('lending.dueDate')}: {dayjs(item.dueDate).format('D MMM')} {item.daysOverdue > 0 ? `(${item.daysOverdue}d overdue)` : ''}
                  </div>
                </div>
                {item.memberPhone && (
                  <div className="row">
                    <a className="button secondary" href={buildWhatsAppLink(item.memberPhone, message)} target="_blank" rel="noreferrer">
                      WhatsApp
                    </a>
                    <a className="button ghost" href={buildSmsLink(item.memberPhone, message)}>
                      SMS
                    </a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {groups?.length === 0 && <p>Nothing due soon. 🎉</p>}

      <div className="card stack">
        <div className="spread">
          <h2>Printable overdue slips</h2>
          <button type="button" className="secondary" onClick={() => window.print()}>
            {t('common.print')}
          </button>
        </div>
        {(slips ?? []).map((slip) => (
          <div key={slip.memberName + slip.classGroup} className="card">
            <strong>{slip.memberName}</strong> {slip.classGroup ? `(${slip.classGroup})` : ''}
            <ul>
              {slip.items.map((i, idx) => (
                <li key={idx}>
                  {i.title} — due {dayjs(i.dueDate).format('D MMM YYYY')}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
