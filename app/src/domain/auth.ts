import type { NoolagamDB } from '../db/schema';
import type { StaffRole, StaffUser } from '../db/types';
import { newId } from './ids';
import { recordAudit } from './audit';

function getCrypto(): Crypto {
  // Works in both the browser and Node's test environment (Node >=19 exposes webcrypto globally).
  return globalThis.crypto;
}

function bufferToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  getCrypto().getRandomValues(bytes);
  return bufferToHex(bytes.buffer);
}

/** PBKDF2-SHA256 with 100k iterations — appropriate for a short staff PIN on a shared device. */
async function derivePinHash(pin: string, salt: string): Promise<string> {
  const subtle = getCrypto().subtle;
  const keyMaterial = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 100_000, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
  return bufferToHex(bits);
}

function randomRecoveryCode(): string {
  const bytes = new Uint8Array(6);
  getCrypto().getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => (b % 36).toString(36))
    .join('')
    .toUpperCase();
}

export async function createStaffUser(
  db: NoolagamDB,
  params: { name: string; role: StaffRole; pin: string },
  now = Date.now(),
): Promise<{ user: StaffUser; recoveryCode: string }> {
  const salt = randomSalt();
  const pinHash = await derivePinHash(params.pin, salt);
  const recoveryCode = randomRecoveryCode();
  const recoverySalt = randomSalt();
  const recoveryHash = await derivePinHash(recoveryCode, recoverySalt);
  const user: StaffUser = {
    id: newId(),
    name: params.name,
    role: params.role,
    pinHash,
    salt,
    recoveryCode: `${recoverySalt}:${recoveryHash}`,
    active: true,
    createdAt: now,
  };
  await db.staff.add(user);
  // The recovery code is returned once, in plain text, for the volunteer to write down;
  // it is never stored or shown again — only its hash is kept.
  return { user, recoveryCode };
}

export async function verifyPin(db: NoolagamDB, staffId: string, pin: string): Promise<boolean> {
  const user = await db.staff.get(staffId);
  if (!user || !user.active) return false;
  const candidate = await derivePinHash(pin, user.salt);
  return candidate === user.pinHash;
}

/** Account recovery without email: the one-time recovery code set up at account creation. */
export async function resetPinWithRecoveryCode(db: NoolagamDB, staffId: string, recoveryCode: string, newPin: string, now = Date.now()): Promise<boolean> {
  const user = await db.staff.get(staffId);
  if (!user?.recoveryCode) return false;
  const [recoverySalt, recoveryHash] = user.recoveryCode.split(':');
  const candidate = await derivePinHash(recoveryCode, recoverySalt);
  if (candidate !== recoveryHash) return false;
  const salt = randomSalt();
  const pinHash = await derivePinHash(newPin, salt);
  await db.staff.update(staffId, { pinHash, salt });
  await recordAudit(db, { action: 'reset_pin_via_recovery', entityType: 'staff', entityId: staffId }, now);
  return true;
}

export function canPerform(role: StaffRole, action: 'lend' | 'add_book' | 'manage_members' | 'change_settings' | 'view_reports' | 'delete_records'): boolean {
  const permissions: Record<StaffRole, string[]> = {
    librarian: ['lend', 'add_book', 'manage_members', 'change_settings', 'view_reports', 'delete_records'],
    volunteer: ['lend', 'add_book', 'view_reports'],
    teacher: ['view_reports'],
    readonly: [],
  };
  return permissions[role].includes(action);
}
