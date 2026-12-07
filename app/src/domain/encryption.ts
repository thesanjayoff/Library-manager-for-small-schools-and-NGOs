/**
 * Optional passphrase-based encryption for exported backup files (AES-GCM,
 * key derived with PBKDF2). This protects a backup file that leaves the
 * device (a USB stick, a cloud drive); it does not encrypt the live
 * IndexedDB database on disk — see the README's "known limitations" for why
 * full at-rest database encryption isn't implemented in this version.
 */

const PBKDF2_ITERATIONS = 150_000;
const MAGIC = 'NOOLAGAM-ENC-V1';

function getCrypto(): Crypto {
  return globalThis.crypto;
}

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const subtle = getCrypto().subtle;
  const keyMaterial = await subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function toBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export interface EncryptedPayload {
  magic: string;
  salt: string;
  iv: string;
  ciphertext: string;
}

export async function encryptJson(plaintext: string, passphrase: string): Promise<EncryptedPayload> {
  const salt = getCrypto().getRandomValues(new Uint8Array(16));
  const iv = getCrypto().getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const ciphertext = await getCrypto().subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  return { magic: MAGIC, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(ciphertext) };
}

export async function decryptJson(payload: EncryptedPayload, passphrase: string): Promise<string> {
  if (payload.magic !== MAGIC) throw new Error('Not a recognized encrypted Noolagam backup.');
  const salt = fromBase64(payload.salt);
  const iv = fromBase64(payload.iv);
  const key = await deriveKey(passphrase, salt);
  try {
    const plaintext = await getCrypto().subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, fromBase64(payload.ciphertext) as BufferSource);
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new Error('Incorrect password, or the backup file is corrupted.');
  }
}

export function isEncryptedPayload(data: unknown): data is EncryptedPayload {
  return !!data && typeof data === 'object' && (data as EncryptedPayload).magic === MAGIC;
}
