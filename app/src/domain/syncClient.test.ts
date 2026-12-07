import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { saveSettings } from './settings';
import { SyncError, runSync } from './syncClient';
import type { BiblioRecord } from '../db/types';

let db: NoolagamDB;
let dbCounter = 0;

function makeBiblio(overrides: Partial<BiblioRecord> = {}): BiblioRecord {
  return {
    id: newId(),
    titleEn: 'A Book',
    authors: ['Someone'],
    language: 'en',
    subjects: [],
    genreTags: [],
    searchTokens: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

beforeEach(async () => {
  dbCounter++;
  db = createTestDb(`test-syncclient-${dbCounter}-${newId()}`);
  await db.open();
});

afterEach(async () => {
  db.close();
  vi.unstubAllGlobals();
});

describe('runSync', () => {
  it('refuses to run without a configured sync server', async () => {
    await expect(runSync(db)).rejects.toThrow(SyncError);
  });

  it('pushes locally-changed records and events, and merges what the server sends back', async () => {
    await saveSettings(db, { syncServerUrl: 'https://sync.example.org' });
    const localBiblio = makeBiblio({ updatedAt: Date.now() });
    await db.biblios.add(localBiblio);

    const remoteBiblio = makeBiblio({ titleEn: 'From another device', updatedAt: Date.now() + 1000 });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        serverTime: 999999,
        pull: {
          biblios: [remoteBiblio],
          items: [],
          members: [],
          loanEvents: [],
          conflicts: [],
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const summary = await runSync(db);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://sync.example.org/api/sync',
      expect.objectContaining({ method: 'POST' }),
    );
    const sentBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sentBody.push.biblios.map((b: BiblioRecord) => b.id)).toContain(localBiblio.id);

    expect(summary.pushed.biblios).toBe(1);
    expect(summary.pulled.biblios).toBe(1);

    const stored = await db.biblios.get(remoteBiblio.id);
    expect(stored?.titleEn).toBe('From another device');

    const settings = await db.settings.get('app_settings');
    expect((settings?.value as { lastSyncedAt?: number }).lastSyncedAt).toBe(999999);
  });

  it('rebuilds the loans projection from pulled loan events', async () => {
    await saveSettings(db, { syncServerUrl: 'https://sync.example.org' });
    const itemId = newId();
    const memberId = newId();
    const loanId = newId();

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        serverTime: 1000,
        pull: {
          biblios: [],
          items: [],
          members: [],
          loanEvents: [{ id: newId(), ts: 500, type: 'checkout', itemId, memberId, loanId, dueDate: 600, deviceId: 'other-device' }],
          conflicts: [],
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await runSync(db);

    const loan = await db.loans.get(loanId);
    expect(loan?.status).toBe('active');
    expect(loan?.itemId).toBe(itemId);
  });

  it('records a concurrent-checkout conflict the server reports', async () => {
    await saveSettings(db, { syncServerUrl: 'https://sync.example.org' });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        serverTime: 1000,
        pull: {
          biblios: [],
          items: [],
          members: [],
          loanEvents: [],
          conflicts: [{ itemId: 'item1', firstLoanId: 'loanA', secondLoanId: 'loanB', detectedAt: 500 }],
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const summary = await runSync(db);
    expect(summary.pulled.conflicts).toBe(1);
    const conflicts = await db.syncConflicts.toArray();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].entityId).toBe('item1');
  });

  it('wraps a network failure in SyncError', async () => {
    await saveSettings(db, { syncServerUrl: 'https://sync.example.org' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(runSync(db)).rejects.toThrow(SyncError);
  });
});
