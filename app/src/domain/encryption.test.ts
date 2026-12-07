import { describe, expect, it } from 'vitest';
import { decryptJson, encryptJson, isEncryptedPayload } from './encryption';

describe('backup encryption', () => {
  it('round-trips plaintext through encrypt/decrypt with the right passphrase', async () => {
    const original = JSON.stringify({ hello: 'world', tamil: 'வணக்கம்' });
    const payload = await encryptJson(original, 'correct-horse-battery-staple');
    expect(isEncryptedPayload(payload)).toBe(true);
    const decrypted = await decryptJson(payload, 'correct-horse-battery-staple');
    expect(decrypted).toBe(original);
  });

  it('refuses to decrypt with the wrong passphrase', async () => {
    const payload = await encryptJson('secret data', 'right-password');
    await expect(decryptJson(payload, 'wrong-password')).rejects.toThrow();
  });

  it('produces different ciphertext each time (random salt/iv), even for the same input', async () => {
    const a = await encryptJson('same text', 'pw');
    const b = await encryptJson('same text', 'pw');
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });
});
