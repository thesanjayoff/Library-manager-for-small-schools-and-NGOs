import type { NoolagamDB } from '../db/schema';
import type { Member } from '../db/types';
import { newId } from './ids';
import { buildSearchTokens } from './text';
import { recordAudit } from './audit';

export type NewMember = Omit<Member, 'id' | 'searchTokens' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'fieldUpdatedAt'>;

function tokensFor(m: Pick<Member, 'name' | 'nameTa' | 'barcode' | 'classGroup'>): string[] {
  return buildSearchTokens([m.name, m.nameTa, m.barcode, m.classGroup]);
}

export async function createMember(db: NoolagamDB, data: NewMember, actorStaffId?: string, now = Date.now()): Promise<Member> {
  const byBarcode = await db.members.where('barcode').equals(data.barcode).first();
  if (byBarcode) throw new Error(`Member barcode ${data.barcode} is already in use.`);
  const member: Member = { ...data, id: newId(), searchTokens: tokensFor(data), createdAt: now, updatedAt: now, deletedAt: null };
  await db.members.add(member);
  await recordAudit(db, { action: 'create_member', entityType: 'member', entityId: member.id, actorStaffId });
  return member;
}

export async function updateMember(db: NoolagamDB, id: string, patch: Partial<NewMember>, actorStaffId?: string, now = Date.now()): Promise<void> {
  const existing = await db.members.get(id);
  if (!existing) throw new Error('Member not found');
  const merged = { ...existing, ...patch };
  const fieldUpdatedAt = { ...(existing.fieldUpdatedAt ?? {}) };
  for (const key of Object.keys(patch) as Array<keyof NewMember>) {
    if (existing[key] !== (merged as Member)[key]) fieldUpdatedAt[key] = now;
  }
  await db.members.update(id, { ...patch, searchTokens: tokensFor(merged), updatedAt: now, fieldUpdatedAt });
  void actorStaffId;
}

export async function softDeleteMember(db: NoolagamDB, id: string, actorStaffId?: string, now = Date.now()): Promise<void> {
  const existing = await db.members.get(id);
  await db.members.update(id, { deletedAt: now, updatedAt: now, fieldUpdatedAt: { ...(existing?.fieldUpdatedAt ?? {}), deletedAt: now } });
  await recordAudit(db, { action: 'delete_member', entityType: 'member', entityId: id, actorStaffId });
}

export async function restoreMember(db: NoolagamDB, id: string, actorStaffId?: string, now = Date.now()): Promise<void> {
  const existing = await db.members.get(id);
  await db.members.update(id, { deletedAt: null, updatedAt: now, fieldUpdatedAt: { ...(existing?.fieldUpdatedAt ?? {}), deletedAt: now } });
  await recordAudit(db, { action: 'restore_member', entityType: 'member', entityId: id, actorStaffId });
}

/** Bulk end-of-year class promotion, e.g. "Class 3" -> "Class 4". Caller previews the mapping first. */
export async function promoteClasses(
  db: NoolagamDB,
  mapping: Record<string, string | null>, // null = graduate (leave the school)
  actorStaffId?: string,
  now = Date.now(),
): Promise<{ promoted: number; graduated: number }> {
  let promoted = 0;
  let graduated = 0;
  const members = await db.members.where('status').equals('active').toArray();
  for (const member of members) {
    if (!member.classGroup || !(member.classGroup in mapping)) continue;
    const next = mapping[member.classGroup];
    const fieldUpdatedAt = { ...(member.fieldUpdatedAt ?? {}) };
    if (next === null) {
      fieldUpdatedAt.status = now;
      fieldUpdatedAt.archivedAt = now;
      await db.members.update(member.id, { status: 'graduated', archivedAt: now, updatedAt: now, fieldUpdatedAt });
      graduated++;
    } else {
      fieldUpdatedAt.classGroup = now;
      fieldUpdatedAt.searchTokens = now;
      await db.members.update(member.id, { classGroup: next, searchTokens: tokensFor({ ...member, classGroup: next }), updatedAt: now, fieldUpdatedAt });
      promoted++;
    }
  }
  await recordAudit(db, { action: 'promote_classes', actorStaffId, details: JSON.stringify(mapping) });
  return { promoted, graduated };
}

/**
 * Removes personal data (name, Tamil name, guardian contact) from a member
 * who has been archived for longer than `afterDays`, replacing the name with
 * an anonymous label. Barcode and class/type are kept so aggregate reports
 * ("graduated students who borrowed books") still work.
 */
export async function scrubExpiredArchivedMembers(db: NoolagamDB, afterDays: number, now = Date.now()): Promise<number> {
  const cutoff = now - afterDays * 24 * 60 * 60 * 1000;
  const candidates = await db.members
    .where('status')
    .equals('graduated')
    .filter((m) => !!m.archivedAt && m.archivedAt < cutoff && !m.piiRemovedAt)
    .toArray();
  for (const member of candidates) {
    // Explicit fieldUpdatedAt entries for every scrubbed field matter here, not
    // just cosmetically: without them, a field-level sync merge falls back to
    // this record's `createdAt` for "when was this scrubbed field last
    // touched" — so an older explicit edit to e.g. guardianPhone from another
    // device, made before the scrub but with its own real timestamp, could
    // beat the scrub's blank-out and silently resurrect PII the erasure was
    // meant to remove for good.
    const fieldUpdatedAt = { ...(member.fieldUpdatedAt ?? {}) };
    for (const field of ['name', 'nameTa', 'guardianName', 'guardianPhone', 'piiRemovedAt', 'searchTokens'] as const) {
      fieldUpdatedAt[field] = now;
    }
    await db.members.update(member.id, {
      name: 'Archived member',
      nameTa: undefined,
      guardianName: undefined,
      guardianPhone: undefined,
      piiRemovedAt: now,
      searchTokens: [],
      updatedAt: now,
      fieldUpdatedAt,
    });
  }
  return candidates.length;
}

/** Full export of one member's data for a DPDP-style data-portability request. */
export async function exportMemberData(db: NoolagamDB, memberId: string) {
  const member = await db.members.get(memberId);
  const loans = await db.loans.where('memberId').equals(memberId).toArray();
  const reservations = await db.reservations.where('memberId').equals(memberId).toArray();
  const fines = await db.fines.where('memberId').equals(memberId).toArray();
  return { member, loans, reservations, fines };
}

/** Full erasure of one member's data on request, keeping only anonymous loan counts (never the member row itself). */
export async function deleteMemberData(db: NoolagamDB, memberId: string, actorStaffId?: string, now = Date.now()): Promise<void> {
  await db.transaction('rw', db.members, db.loans, async () => {
    const loans = await db.loans.where('memberId').equals(memberId).toArray();
    for (const loan of loans) {
      await db.loans.update(loan.id, { memberId: null, updatedAt: now });
    }
    await db.members.delete(memberId);
  });
  await recordAudit(db, { action: 'delete_member_data', entityType: 'member', entityId: memberId, actorStaffId });
}
