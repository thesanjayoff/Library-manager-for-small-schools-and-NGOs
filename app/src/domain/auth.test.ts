import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { canPerform, createStaffUser, resetPinWithRecoveryCode, verifyPin } from './auth';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-auth-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

describe('staff PIN auth', () => {
  it('verifies the correct PIN and rejects a wrong one', async () => {
    const { user } = await createStaffUser(db, { name: 'Librarian', role: 'librarian', pin: '1234' });
    expect(await verifyPin(db, user.id, '1234')).toBe(true);
    expect(await verifyPin(db, user.id, '9999')).toBe(false);
  });

  it('never stores the PIN or recovery code in plain text', async () => {
    const { user, recoveryCode } = await createStaffUser(db, { name: 'Volunteer', role: 'volunteer', pin: '5678' });
    expect(user.pinHash).not.toBe('5678');
    expect(user.recoveryCode).not.toContain(recoveryCode);
  });

  it('resets the PIN with a valid recovery code, without needing email', async () => {
    const { user, recoveryCode } = await createStaffUser(db, { name: 'Librarian', role: 'librarian', pin: '1111' });
    const ok = await resetPinWithRecoveryCode(db, user.id, recoveryCode, '2222');
    expect(ok).toBe(true);
    expect(await verifyPin(db, user.id, '2222')).toBe(true);
    expect(await verifyPin(db, user.id, '1111')).toBe(false);
  });

  it('refuses to reset with a wrong recovery code', async () => {
    const { user } = await createStaffUser(db, { name: 'Librarian', role: 'librarian', pin: '1111' });
    const ok = await resetPinWithRecoveryCode(db, user.id, 'WRONGCODE', '2222');
    expect(ok).toBe(false);
    expect(await verifyPin(db, user.id, '1111')).toBe(true);
  });
});

describe('canPerform / roles', () => {
  it('gives librarians full access and read-only none', () => {
    expect(canPerform('librarian', 'delete_records')).toBe(true);
    expect(canPerform('readonly', 'lend')).toBe(false);
  });

  it('lets volunteers lend and add books but not change settings', () => {
    expect(canPerform('volunteer', 'lend')).toBe(true);
    expect(canPerform('volunteer', 'change_settings')).toBe(false);
  });

  it('lets teachers view reports only', () => {
    expect(canPerform('teacher', 'view_reports')).toBe(true);
    expect(canPerform('teacher', 'lend')).toBe(false);
  });
});
