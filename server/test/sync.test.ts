import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { handleSync } from '../src/sync.ts';
import { searchOpac } from '../src/opac.ts';

function biblio(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    titleEn: 'Shared Book',
    price: 100,
    shelfLocation: 'A1',
    authors: [],
    language: 'en',
    subjects: [],
    genreTags: [],
    searchTokens: ['shared', 'book'],
    updatedAt: 1000,
    fieldUpdatedAt: { titleEn: 1000, price: 1000, shelfLocation: 1000 },
    ...overrides,
  };
}

test('a record pushed by one device is pulled by another', () => {
  const db = openDb(':memory:');
  handleSync(db, { deviceId: 'A', since: 0, push: { biblios: [biblio()] } });
  const result = handleSync(db, { deviceId: 'B', since: 0, push: {} });
  assert.equal(result.pull.biblios?.length, 1);
  assert.equal(result.pull.biblios?.[0].titleEn, 'Shared Book');
});

test('field-level merge preserves two devices independent edits to the same record', () => {
  const db = openDb(':memory:');
  handleSync(db, { deviceId: 'seed', since: 0, push: { biblios: [biblio()] } });

  const deviceAEdit = biblio({ price: 150, updatedAt: 2000, fieldUpdatedAt: { titleEn: 1000, price: 2000, shelfLocation: 1000 } });
  const deviceBEdit = biblio({ shelfLocation: 'B2', updatedAt: 2500, fieldUpdatedAt: { titleEn: 1000, price: 1000, shelfLocation: 2500 } });

  handleSync(db, { deviceId: 'A', since: 0, push: { biblios: [deviceAEdit] } });
  handleSync(db, { deviceId: 'B', since: 0, push: { biblios: [deviceBEdit] } });

  const result = handleSync(db, { deviceId: 'C', since: 0, push: {} });
  const merged = result.pull.biblios?.find((b) => b.id === 'b1');
  assert.equal(merged?.price, 150);
  assert.equal(merged?.shelfLocation, 'B2');
});

test('two devices checking out the same item offline produces a visible conflict', () => {
  const db = openDb(':memory:');
  const eventA = { id: 'e1', ts: 100, type: 'checkout', itemId: 'item1', memberId: 'm1', loanId: 'loanA', deviceId: 'devA' };
  const eventB = { id: 'e2', ts: 200, type: 'checkout', itemId: 'item1', memberId: 'm2', loanId: 'loanB', deviceId: 'devB' };

  handleSync(db, { deviceId: 'A', since: 0, push: { loanEvents: [eventA] as never } });
  const result = handleSync(db, { deviceId: 'B', since: 0, push: { loanEvents: [eventB] as never } });

  assert.equal(result.pull.conflicts.length, 1);
  assert.equal(result.pull.conflicts[0].itemId, 'item1');
});

test('pull only returns records newer than "since"', () => {
  const db = openDb(':memory:');
  handleSync(db, { deviceId: 'A', since: 0, push: { biblios: [biblio({ updatedAt: 1000, fieldUpdatedAt: { titleEn: 1000 } })] } });
  const laterSync = handleSync(db, { deviceId: 'B', since: Date.now() + 10_000, push: {} });
  assert.equal(laterSync.pull.biblios?.length, 0);
});

test('OPAC search exposes title/availability but never member data', () => {
  const db = openDb(':memory:');
  handleSync(db, {
    deviceId: 'A',
    since: 0,
    push: {
      biblios: [biblio()],
      items: [
        { id: 'i1', biblioId: 'b1', barcode: 'BC1', status: 'available', itemType: 'standard', acquisitionSource: 'purchase', shelfLocation: 'A1', updatedAt: 1000, fieldUpdatedAt: {} },
      ] as never,
    },
  });
  const results = searchOpac(db, 'shared');
  assert.equal(results.length, 1);
  assert.equal(results[0].availableCopies, 1);
  assert.equal(JSON.stringify(results).includes('member'), false);
});
