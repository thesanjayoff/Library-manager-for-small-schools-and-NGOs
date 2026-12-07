import type { NoolagamDB } from '../db/schema';
import type { ChangeLogEntry } from '../db/types';
import { newId, getDeviceId } from './ids';

/** Field-level history, so a sync merge conflict can show "what changed, where, when, by whom". */
export async function logChange(
  db: NoolagamDB,
  params: Pick<ChangeLogEntry, 'entityType' | 'entityId' | 'field' | 'oldValue' | 'newValue'> & { actorStaffId?: string },
  now = Date.now(),
): Promise<void> {
  const entry: ChangeLogEntry = {
    id: newId(),
    ts: now,
    deviceId: getDeviceId(),
    ...params,
  };
  await db.changeLog.add(entry);
}

export async function historyFor(db: NoolagamDB, entityType: ChangeLogEntry['entityType'], entityId: string): Promise<ChangeLogEntry[]> {
  return db.changeLog.where({ entityType, entityId }).sortBy('ts');
}
