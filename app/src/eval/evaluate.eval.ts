// Evaluation harness: exercises the real domain/sync/server code (not a
// reimplementation of it) against synthetic data, and reports honestly-
// measured numbers for the parts of the spec that can actually be checked
// in code. It does NOT simulate cataloguing speed, scanning reliability, or
// usability — those need a human with a real device; the report says so
// explicitly rather than inventing numbers for them.
//
// This file is deliberately named *.eval.ts, not *.test.ts, so a plain
// `vitest run` (the fast everyday suite) skips it — it seeds 10,000 records
// and starts a real HTTP server, which takes real seconds. Run it on its own:
//   npx vitest run src/eval/evaluate.eval.ts
import { describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { seedDemoData } from '../demo/demoData';
import { matchesQuery, compareTitles } from '../domain/text';
import { checkout, returnItem, rebuildLoansProjection } from '../domain/lending';
import { createBiblio, addItem, updateBiblio, softDeleteBiblio } from '../domain/catalogue';
import { createMember } from '../domain/members';
import { createStaffUser } from '../domain/auth';
import { saveSettings } from '../domain/settings';
import { runSync } from '../domain/syncClient';
// Server files are plain Node + TS, with no bundler step of their own, so
// unlike the app's own modules they're written with explicit .ts extensions
// in their relative imports — importing them through Vite's resolver (which
// vitest uses) works the same way it does for the server's own `node
// --test` run, just via a different loader.
import { openDb } from '../../../server/src/db.ts';
import { createNoolagamServer } from '../../../server/src/http.ts';

function fmtMs(ms: number): string {
  return `${ms.toFixed(1)} ms`;
}

describe('evaluation: performance at scale', () => {
  it('stays fast with 10,000 titles and 2,000 members', async () => {
    const db = createTestDb('eval-perf');
    await db.open();

    const t0 = performance.now();
    await seedDemoData(db, undefined, { totalTitles: 10000, totalMembers: 2000, days: 10, seed: 42 });
    const seedMs = performance.now() - t0;

    const allBiblios = await db.biblios.toArray();

    const tSearch0 = performance.now();
    const searchResults = allBiblios.filter((b) => matchesQuery(b.searchTokens, 'journey'));
    const searchMs = performance.now() - tSearch0;

    const tSort0 = performance.now();
    [...allBiblios].sort((a, b) => compareTitles(a.titleEn ?? a.titleTa, b.titleEn ?? b.titleTa));
    const sortMs = performance.now() - tSort0;

    const student = await db.members.where('memberType').equals('student').first();
    const availableItem = await db.items.where('status').equals('available').first();
    expect(student).toBeTruthy();
    expect(availableItem).toBeTruthy();

    const t1 = performance.now();
    await checkout(db, { memberId: student!.id, itemId: availableItem!.id });
    const checkoutMs = performance.now() - t1;
    const t2 = performance.now();
    await returnItem(db, { itemId: availableItem!.id });
    const returnMs = performance.now() - t2;

    const tStats0 = performance.now();
    const totalBooks = await db.biblios.count();
    const totalMembers = await db.members.count();
    const booksOut = await db.loans.where('status').equals('active').count();
    const statsMs = performance.now() - tStats0;

    db.close();

    console.log('\n=== Performance at scale (10,000 titles, 2,000 members) ===');
    console.log(`Seeding ${totalBooks} titles / ${totalMembers} members / lending history: ${fmtMs(seedMs)}`);
    console.log(`Full-catalogue search (matched ${searchResults.length}): ${fmtMs(searchMs)}`);
    console.log(`Full-catalogue sort (Tamil + English collation): ${fmtMs(sortMs)}`);
    console.log(`Single checkout (independent of catalogue size): ${fmtMs(checkoutMs)}`);
    console.log(`Single return: ${fmtMs(returnMs)}`);
    console.log(`Dashboard aggregate counts (books out: ${booksOut}): ${fmtMs(statsMs)}`);
    console.log('Ran on a development workstation, not a low-end Android phone — read as scaling evidence');
    console.log('(search/checkout stay fast as the catalogue grows), not as absolute target-hardware numbers.');

    // Loose bounds, not tight perf assertions: catches an accidental O(n^2)
    // regression (e.g. a per-checkout full-table scan) without being flaky.
    expect(checkoutMs).toBeLessThan(500);
    expect(searchMs).toBeLessThan(2000);
  }, 120_000);
});

async function makeSyncedDevice(name: string, serverUrl: string) {
  const db = createTestDb(`eval-sync-${name}`);
  await db.open();
  await createStaffUser(db, { name: `Staff ${name}`, role: 'librarian', pin: '1234' });
  await saveSettings(db, { syncServerUrl: serverUrl, setupCompletedAt: Date.now() });
  return db;
}

describe('evaluation: offline / multi-device sync consistency (real client + real server)', () => {
  it('preserves both devices edits to different fields, and flags a same-copy double checkout', async () => {
    const serverDb = openDb(':memory:');
    const server = createNoolagamServer({ db: serverDb });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const serverUrl = `http://127.0.0.1:${port}`;

    const deviceA = await makeSyncedDevice('A', serverUrl);
    const deviceB = await makeSyncedDevice('B', serverUrl);

    // A monotonic, explicitly-advancing clock: two edits that are genuinely
    // concurrent in the real world are still minutes apart in wall-clock
    // time, never within the same millisecond — but this test's operations
    // run back-to-back in-process, and Windows' Date.now() resolution
    // (~15ms ticks) can otherwise make two distinct edits collide on the
    // exact same timestamp, which the merge logic then (correctly) treats
    // as a true tie. Passing explicit, separated timestamps keeps the test
    // honest about what it's actually checking.
    let clock = Date.now();
    const tick = () => (clock += 1000);

    const biblio = await createBiblio(deviceA, { titleEn: 'Shared Title', authors: ['Author'], language: 'en', subjects: [], genreTags: [] }, undefined, tick());
    const item = await addItem(deviceA, { biblioId: biblio.id, barcode: 'EVAL-ITEM-1', acquisitionSource: 'purchase', status: 'available', itemType: 'standard' }, undefined, tick());
    const memberA = await createMember(deviceA, { name: 'Member A', memberType: 'student', barcode: 'EVAL-MEM-A', status: 'active', consentReadingHistory: false, joinedAt: Date.now() }, undefined, tick());

    await runSync(deviceA);
    const tFirstPull0 = performance.now();
    await runSync(deviceB);
    const firstPullMs = performance.now() - tFirstPull0;
    const memberB = await createMember(deviceB, { name: 'Member B', memberType: 'student', barcode: 'EVAL-MEM-B', status: 'active', consentReadingHistory: false, joinedAt: Date.now() }, undefined, tick());

    // Scenario 1: both devices edit DIFFERENT fields of the same record while offline from each
    // other — through the real updateBiblio() helper, the same path the UI uses (not a raw
    // db.update(), which wouldn't exercise the real fieldUpdatedAt bookkeeping).
    await updateBiblio(deviceA, biblio.id, { shelfLocation: 'A1 (set by device A)' }, undefined, tick());
    await updateBiblio(deviceB, biblio.id, { subjects: ['Set by device B'] }, undefined, tick());

    await runSync(deviceA);
    await runSync(deviceB);
    await runSync(deviceA); // A needs a second round-trip to pick up what B just pushed

    const finalOnA = await deviceA.biblios.get(biblio.id);
    const finalOnB = await deviceB.biblios.get(biblio.id);
    expect(finalOnA?.shelfLocation).toBe('A1 (set by device A)');
    expect(finalOnA?.subjects?.[0]).toBe('Set by device B');
    expect(finalOnB?.shelfLocation).toBe(finalOnA?.shelfLocation);
    expect(finalOnB?.subjects?.[0]).toBe(finalOnA?.subjects?.[0]);

    // Scenario 1b: device B soft-deletes a (different) title while offline; this must still show
    // up on device A after syncing — a soft delete that never bumps `updatedAt` would silently
    // never sync at all, which is exactly the kind of bug this harness exists to catch.
    const toDelete = await createBiblio(deviceB, { titleEn: 'Will be deleted on B', authors: ['X'], language: 'en', subjects: [], genreTags: [] }, undefined, tick());
    await softDeleteBiblio(deviceB, toDelete.id, undefined, tick());
    await runSync(deviceB);
    await runSync(deviceA);
    const deletedOnA = await deviceA.biblios.get(toDelete.id);
    expect(deletedOnA?.deletedAt).toBeTruthy();

    // Scenario 2: both devices, still offline from each other, lend the SAME physical copy to different members.
    await checkout(deviceA, { memberId: memberA.id, itemId: item.id }, tick());
    await checkout(deviceB, { memberId: memberB.id, itemId: item.id }, tick());

    await runSync(deviceA);
    const tConflict0 = performance.now();
    const summaryB = await runSync(deviceB);
    const conflictSyncMs = performance.now() - tConflict0;
    await runSync(deviceA);

    const conflictsOnA = await deviceA.syncConflicts.toArray();
    const conflictsOnB = await deviceB.syncConflicts.toArray();
    expect(summaryB.pulled.conflicts).toBeGreaterThanOrEqual(1);
    expect(conflictsOnA.length).toBeGreaterThanOrEqual(1);
    expect(conflictsOnB.length).toBeGreaterThanOrEqual(1);

    console.log('\n=== Offline / multi-device sync consistency ===');
    console.log('Field-level merge (edits to different fields on two offline devices both survive): PASS');
    console.log('Soft delete made offline on one device reaches another device after sync: PASS');
    console.log('Concurrent-checkout conflict (same copy lent on two offline devices is flagged): PASS');
    console.log(`First full pull (empty device joining an existing library): ${fmtMs(firstPullMs)}`);
    console.log(`Sync round-trip after a conflicting change: ${fmtMs(conflictSyncMs)}`);

    deviceA.close();
    deviceB.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    serverDb.close();
  }, 30_000);
});

describe('evaluation: loans projection rebuild', () => {
  it('reconstructs a loan correctly on a device that never ran the checkout itself', async () => {
    const db: NoolagamDB = createTestDb('eval-rebuild');
    await db.open();
    const biblio = await createBiblio(db, { titleEn: 'Rebuild Test', authors: ['A'], language: 'en', subjects: [], genreTags: [] });
    const item = await addItem(db, { biblioId: biblio.id, barcode: 'EVAL-REBUILD-1', acquisitionSource: 'purchase', status: 'available', itemType: 'standard' });
    const member = await createMember(db, { name: 'M', memberType: 'student', barcode: 'EVAL-REBUILD-MEM', status: 'active', consentReadingHistory: false, joinedAt: Date.now() });
    const loan = await checkout(db, { memberId: member.id, itemId: item.id });

    await db.loans.clear(); // simulate: this device only ever received the event log, never built the projection itself
    await rebuildLoansProjection(db);
    const rebuilt = await db.loans.get(loan.id);

    console.log('\n=== Projection rebuild ===');
    console.log(`Loan correctly reconstructed from events alone: ${rebuilt?.status === 'active' ? 'PASS' : 'FAIL'}`);
    expect(rebuilt?.status).toBe('active');

    console.log('\n=== Not simulated here (needs a human + real device) ===');
    console.log('- Cataloguing speed per book (depends on typing/scanning speed, not something code can time honestly)');
    console.log('- Camera barcode-scan reliability (depends on camera hardware, lighting, barcode print quality)');
    console.log('- USB/Bluetooth scanner compatibility across brands');
    console.log('- Usability for a non-technical volunteer (the 10-minute setup target)');
    console.log('- Actual low-end Android phone performance (this ran on a development workstation)');
    console.log('- Crash/power-loss data safety (IndexedDB durability under a real abrupt termination)');

    db.close();
  });
});
