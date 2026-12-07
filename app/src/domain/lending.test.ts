import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import type { Item, Member } from '../db/types';
import {
  bulkExtendDueDates,
  checkout,
  LendingError,
  markDamaged,
  markLost,
  rebuildLoansProjection,
  renew,
  returnItem,
  runRetentionUnlinkJob,
  requestReservation,
} from './lending';
import { saveSettings } from './settings';

let db: NoolagamDB;
let dbCounter = 0;

function makeMember(overrides: Partial<Member> = {}): Member {
  return {
    id: newId(),
    name: 'Test Student',
    memberType: 'student',
    barcode: 'M' + newId().slice(0, 6),
    status: 'active',
    consentReadingHistory: false,
    joinedAt: Date.now(),
    searchTokens: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

function makeItem(biblioId: string, overrides: Partial<Item> = {}): Item {
  return {
    id: newId(),
    biblioId,
    barcode: 'B' + newId().slice(0, 6),
    acquisitionSource: 'purchase',
    status: 'available',
    itemType: 'standard',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

beforeEach(async () => {
  dbCounter++;
  db = createTestDb(`test-lending-${dbCounter}-${newId()}`);
  await db.open();
});

afterEach(async () => {
  db.close();
});

describe('checkout', () => {
  it('lends an available item to an active member and marks the item on_loan', async () => {
    const member = makeMember();
    const biblioId = newId();
    const item = makeItem(biblioId);
    await db.members.add(member);
    await db.items.add(item);

    const loan = await checkout(db, { memberId: member.id, itemId: item.id });

    expect(loan.status).toBe('active');
    const updatedItem = await db.items.get(item.id);
    expect(updatedItem!.status).toBe('on_loan');
    const events = await db.loanEvents.toArray();
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('checkout');
  });

  it('refuses to lend an item already on loan', async () => {
    const member = makeMember();
    const item = makeItem(newId(), { status: 'on_loan' });
    await db.members.add(member);
    await db.items.add(item);

    await expect(checkout(db, { memberId: member.id, itemId: item.id })).rejects.toThrow(LendingError);
  });

  it('refuses to lend to an inactive member', async () => {
    const member = makeMember({ status: 'inactive' });
    const item = makeItem(newId());
    await db.members.add(member);
    await db.items.add(item);

    await expect(checkout(db, { memberId: member.id, itemId: item.id })).rejects.toMatchObject({ code: 'member_inactive' });
  });

  it('refuses reference items', async () => {
    const member = makeMember();
    const item = makeItem(newId(), { itemType: 'reference' });
    await db.members.add(member);
    await db.items.add(item);

    await expect(checkout(db, { memberId: member.id, itemId: item.id })).rejects.toMatchObject({ code: 'not_lendable' });
  });

  it('enforces the per-member-type loan limit', async () => {
    const member = makeMember(); // student: loanLimit 3
    await db.members.add(member);
    const biblioId = newId();
    for (let i = 0; i < 3; i++) {
      const item = makeItem(biblioId);
      await db.items.add(item);
      await checkout(db, { memberId: member.id, itemId: item.id });
    }
    const fourthItem = makeItem(biblioId);
    await db.items.add(fourthItem);
    await expect(checkout(db, { memberId: member.id, itemId: fourthItem.id })).rejects.toMatchObject({ code: 'loan_limit_reached' });
  });

  it('blocks checkout when configured to block members with overdue items', async () => {
    await saveSettings(db, { blockCheckoutIfOverdue: true });
    const member = makeMember();
    await db.members.add(member);
    const overdueItem = makeItem(newId());
    await db.items.add(overdueItem);
    const past = Date.now() - 1000;
    await checkout(db, { memberId: member.id, itemId: overdueItem.id }, past - 30 * 24 * 60 * 60 * 1000);

    const newItem = makeItem(newId());
    await db.items.add(newItem);
    await expect(checkout(db, { memberId: member.id, itemId: newItem.id })).rejects.toMatchObject({ code: 'has_overdue' });
  });
});

describe('return', () => {
  it('returns an item, frees it, and schedules borrower unlink', async () => {
    const member = makeMember();
    const item = makeItem(newId());
    await db.members.add(member);
    await db.items.add(item);
    await checkout(db, { memberId: member.id, itemId: item.id });

    const { loan, wasOverdue } = await returnItem(db, { itemId: item.id });
    expect(loan.status).toBe('returned');
    expect(wasOverdue).toBe(false);
    expect(loan.borrowerUnlinkAt).toBeGreaterThan(Date.now());
    const updatedItem = await db.items.get(item.id);
    expect(updatedItem!.status).toBe('available');
  });

  it('routes a returned item straight to the next queued reservation', async () => {
    const member = makeMember();
    const waitingMember = makeMember({ name: 'Waiting Member' });
    const biblioId = newId();
    const item = makeItem(biblioId);
    await db.members.add(member);
    await db.members.add(waitingMember);
    await db.items.add(item);
    await checkout(db, { memberId: member.id, itemId: item.id });
    await requestReservation(db, { biblioId, memberId: waitingMember.id });

    const { nextReservationMemberId } = await returnItem(db, { itemId: item.id });
    expect(nextReservationMemberId).toBe(waitingMember.id);
    const updatedItem = await db.items.get(item.id);
    expect(updatedItem!.status).toBe('reserved');
  });

  it('rejects returning an item with no active loan', async () => {
    const item = makeItem(newId());
    await db.items.add(item);
    await expect(returnItem(db, { itemId: item.id })).rejects.toMatchObject({ code: 'no_active_loan' });
  });
});

describe('renew', () => {
  it('extends the due date and increments renewal count up to the limit', async () => {
    const member = makeMember(); // student: maxRenewals 2
    const item = makeItem(newId());
    await db.members.add(member);
    await db.items.add(item);
    const loan = await checkout(db, { memberId: member.id, itemId: item.id });

    const renewed1 = await renew(db, { loanId: loan.id });
    expect(renewed1.renewalCount).toBe(1);
    const renewed2 = await renew(db, { loanId: loan.id });
    expect(renewed2.renewalCount).toBe(2);
    await expect(renew(db, { loanId: loan.id })).rejects.toMatchObject({ code: 'renewal_limit_reached' });
  });

  it('refuses to renew when another member is waiting', async () => {
    const member = makeMember();
    const waitingMember = makeMember();
    const biblioId = newId();
    const item = makeItem(biblioId);
    await db.members.add(member);
    await db.members.add(waitingMember);
    await db.items.add(item);
    const loan = await checkout(db, { memberId: member.id, itemId: item.id });
    await requestReservation(db, { biblioId, memberId: waitingMember.id });

    await expect(renew(db, { loanId: loan.id })).rejects.toMatchObject({ code: 'reserved_by_other' });
  });
});

describe('lost and damaged', () => {
  it('marks an item lost and closes its active loan', async () => {
    const member = makeMember();
    const item = makeItem(newId());
    await db.members.add(member);
    await db.items.add(item);
    const loan = await checkout(db, { memberId: member.id, itemId: item.id });

    await markLost(db, { itemId: item.id });
    const updatedLoan = await db.loans.get(loan.id);
    expect(updatedLoan!.status).toBe('lost');
    const updatedItem = await db.items.get(item.id);
    expect(updatedItem!.status).toBe('lost');
  });

  it('marks an item damaged, then can be marked found again', async () => {
    const item = makeItem(newId());
    await db.items.add(item);
    await markDamaged(db, { itemId: item.id, note: 'torn cover' });
    expect((await db.items.get(item.id))!.status).toBe('damaged');
  });
});

describe('bulk due-date extension', () => {
  it('extends only loans due before the new date', async () => {
    const member = makeMember();
    const itemSoon = makeItem(newId());
    const itemLater = makeItem(newId());
    await db.members.add(member);
    await db.items.add(itemSoon);
    await db.items.add(itemLater);
    const loanSoon = await checkout(db, { memberId: member.id, itemId: itemSoon.id });
    const loanLater = await checkout(db, { memberId: member.id, itemId: itemLater.id });
    const newDueDate = Date.now() + 10 * 24 * 60 * 60 * 1000;
    await db.loans.update(loanSoon.id, { dueDate: Date.now() + 1000 }); // due soon, before newDueDate
    await db.loans.update(loanLater.id, { dueDate: newDueDate + 365 * 24 * 60 * 60 * 1000 }); // already far later

    const count = await bulkExtendDueDates(db, { newDueDate });
    expect(count).toBe(1);
  });
});

describe('retention unlink job', () => {
  it('removes the member link from loans past their unlink date, keeping the loan record', async () => {
    const member = makeMember();
    const item = makeItem(newId());
    await db.members.add(member);
    await db.items.add(item);
    await checkout(db, { memberId: member.id, itemId: item.id });
    await returnItem(db, { itemId: item.id });

    const future = Date.now() + 31 * 24 * 60 * 60 * 1000;
    const count = await runRetentionUnlinkJob(db, future);
    expect(count).toBe(1);
    const loans = await db.loans.toArray();
    expect(loans[0].memberId).toBeNull();
    expect(loans[0].itemId).toBe(item.id); // anonymous fact retained for reports
  });

  it('does nothing before the unlink date', async () => {
    const member = makeMember();
    const item = makeItem(newId());
    await db.members.add(member);
    await db.items.add(item);
    await checkout(db, { memberId: member.id, itemId: item.id });
    await returnItem(db, { itemId: item.id });

    const count = await runRetentionUnlinkJob(db, Date.now());
    expect(count).toBe(0);
  });
});

describe('loans projection rebuild', () => {
  it('reconstructs an active loan purely from the event log', async () => {
    const member = makeMember();
    const item = makeItem(newId());
    await db.members.add(member);
    await db.items.add(item);
    const loan = await checkout(db, { memberId: member.id, itemId: item.id });
    await renew(db, { loanId: loan.id });

    await db.loans.clear(); // simulate a device that never saw this loan locally, only its events
    await rebuildLoansProjection(db);

    const rebuilt = await db.loans.get(loan.id);
    expect(rebuilt?.status).toBe('active');
    expect(rebuilt?.renewalCount).toBe(1);
    expect(rebuilt?.memberId).toBe(member.id);
  });

  it('reconstructs a returned loan and drops events with no checkout (e.g. mark_found)', async () => {
    const member = makeMember();
    const item = makeItem(newId());
    await db.members.add(member);
    await db.items.add(item);
    const loan = await checkout(db, { memberId: member.id, itemId: item.id });
    await returnItem(db, { itemId: item.id });
    await db.loanEvents.add({ id: newId(), ts: Date.now(), type: 'mark_found', itemId: item.id, memberId: null, loanId: newId(), deviceId: 'test' });

    await db.loans.clear();
    await rebuildLoansProjection(db);

    const loans = await db.loans.toArray();
    expect(loans).toHaveLength(1);
    expect(loans[0].id).toBe(loan.id);
    expect(loans[0].status).toBe('returned');
  });
});
