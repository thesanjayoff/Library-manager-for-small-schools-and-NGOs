import { useEffect } from 'react';
import { useDb } from '../context/DbContext';
import { runRetentionUnlinkJob } from '../domain/lending';
import { scrubExpiredArchivedMembers } from '../domain/members';
import { exportBackup, isBackupOverdue, recordAutoBackup } from '../domain/backup';
import { APP_NAME } from '../config';

const RUN_INTERVAL_MS = 15 * 60 * 1000; // every 15 minutes the app is open
const MEMBER_PII_RETENTION_DAYS = 365;
const AUTO_BACKUP_MAX_AGE_DAYS = 2;

/**
 * Runs the privacy/retention and backup housekeeping jobs periodically while
 * the app is open. There is no reliable background execution in a PWA, so
 * "periodically while open, plus once at launch" is the practical schedule —
 * documented as a known limitation in the README.
 *
 * `enabled` gates this on setup being complete and a staff member being
 * logged in: the `db` singleton never changes for the life of the app, so if
 * the effect ran unconditionally on mount it would fire once before setup
 * (against an empty database) and never again — an early, misleadingly
 * "0 KB" auto-backup that's never superseded until the next 15-minute tick.
 */
export function useScheduler(enabled: boolean) {
  const db = useDb();

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function runOnce() {
      await runRetentionUnlinkJob(db);
      await scrubExpiredArchivedMembers(db, MEMBER_PII_RETENTION_DAYS);
      if (await isBackupOverdue(db, AUTO_BACKUP_MAX_AGE_DAYS)) {
        const bundle = await exportBackup(db, APP_NAME);
        await recordAutoBackup(db, bundle, 'auto');
      }
    }

    runOnce();
    const interval = setInterval(() => {
      if (!cancelled) runOnce();
    }, RUN_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [db, enabled]);
}
