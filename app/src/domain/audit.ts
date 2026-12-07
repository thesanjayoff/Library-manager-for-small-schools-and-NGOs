import type { NoolagamDB } from '../db/schema';
import { newId } from './ids';

export async function recordAudit(
  db: NoolagamDB,
  params: { action: string; entityType?: string; entityId?: string; actorStaffId?: string; details?: string },
  now = Date.now(),
): Promise<void> {
  await db.auditLog.add({
    id: newId(),
    ts: now,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    actorStaffId: params.actorStaffId,
    details: params.details,
  });
}
