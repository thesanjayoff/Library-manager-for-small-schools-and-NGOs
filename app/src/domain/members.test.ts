import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { checkout } from './lending';
import {
  createMember,
  deleteMemberData,
  exportMemberData,
  promoteClasses,
  scrubExpiredArchivedMembers,
  softDeleteMember,
} from './members';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-members-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

const base = { memberType: 'student' as const, status: 'active' as const, consentReadingHistory: false, joinedAt: Date.now() };

describe('createMember', () => {
  it('rejects a duplicate barcode', async () => {
    await createMember(db, { ...base, name: 'A', barcode: 'M1' });
    await expect(createMember(db, { ...base, name: 'B', barcode: 'M1' })).rejects.toThrow();
  });
});

describe('promoteClasses', () => {
  it('promotes a class and graduates the top class', async () => {
    await createMember(db, { ...base, name: 'A', barcode: 'M1', classGroup: 'Class 3' });
    await createMember(db, { ...base, name: 'B', barcode: 'M2', classGroup: 'Class 5' });

    const result = await promoteClasses(db, { 'Class 3': 'Class 4', 'Class 5': null });
    expect(result.promoted).toBe(1);
    expect(result.graduated).toBe(1);

    const members = await db.members.toArray();
    expect(members.find((m) => m.barcode === 'M1')!.classGroup).toBe('Class 4');
    expect(members.find((m) => m.barcode === 'M2')!.status).toBe('graduated');
  });
});

describe('scrubExpiredArchivedMembers', () => {
  it('removes PII from members archived long enough ago, keeps barcode', async () => {
    const m = await createMember(db, { ...base, name: 'Secret Name', barcode: 'M9' });
    const longAgo = Date.now() - 400 * 24 * 60 * 60 * 1000;
    await db.members.update(m.id, { status: 'graduated', archivedAt: longAgo });

    const count = await scrubExpiredArchivedMembers(db, 365);
    expect(count).toBe(1);
    const fresh = await db.members.get(m.id);
    expect(fresh!.name).not.toBe('Secret Name');
    expect(fresh!.barcode).toBe('M9');
  });

  it('leaves recently archived members untouched', async () => {
    const m = await createMember(db, { ...base, name: 'Secret Name', barcode: 'M9' });
    await db.members.update(m.id, { status: 'graduated', archivedAt: Date.now() });
    const count = await scrubExpiredArchivedMembers(db, 365);
    expect(count).toBe(0);
  });
});

describe('member data export and deletion', () => {
  it('exports a member alongside their loans', async () => {
    const m = await createMember(db, { ...base, name: 'Data Subject', barcode: 'M7' });
    await db.items.add({ id: 'item1', biblioId: 'b1', barcode: 'BC1', acquisitionSource: 'purchase', status: 'available', itemType: 'standard', createdAt: Date.now(), updatedAt: Date.now() });
    await checkout(db, { memberId: m.id, itemId: 'item1' });

    const data = await exportMemberData(db, m.id);
    expect(data.member?.name).toBe('Data Subject');
    expect(data.loans).toHaveLength(1);
  });

  it('deletes a member and unlinks their loans instead of leaving dangling data', async () => {
    const m = await createMember(db, { ...base, name: 'To Delete', barcode: 'M8' });
    await db.items.add({ id: 'item2', biblioId: 'b1', barcode: 'BC2', acquisitionSource: 'purchase', status: 'available', itemType: 'standard', createdAt: Date.now(), updatedAt: Date.now() });
    await checkout(db, { memberId: m.id, itemId: 'item2' });

    await deleteMemberData(db, m.id);
    expect(await db.members.get(m.id)).toBeUndefined();
    const loans = await db.loans.where('itemId').equals('item2').toArray();
    expect(loans[0].memberId).toBeNull();
  });
});

describe('softDeleteMember', () => {
  it('soft-deletes without losing the row', async () => {
    const m = await createMember(db, { ...base, name: 'Soft', barcode: 'M10' });
    await softDeleteMember(db, m.id);
    const fresh = await db.members.get(m.id);
    expect(fresh!.deletedAt).not.toBeNull();
    expect(fresh!.name).toBe('Soft');
  });
});
