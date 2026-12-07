import dayjs from 'dayjs';
import type { NoolagamDB } from '../db/schema';
import type { Item, Loan, LoanEvent, Member } from '../db/types';
import { newId, getDeviceId } from './ids';
import { getSettings } from './settings';
import { recordAudit } from './audit';

export class LendingError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface CheckResult {
  ok: boolean;
  code?: string;
  message?: string;
}

async function activeLoansForMember(db: NoolagamDB, memberId: string): Promise<Loan[]> {
  return db.loans.where({ memberId, status: 'active' }).toArray();
}

/** All the "instant checks" the UI shows before a checkout completes. */
export async function checkCheckoutAllowed(
  db: NoolagamDB,
  member: Member,
  item: Item,
  now: number = Date.now(),
): Promise<CheckResult> {
  if (member.status !== 'active') {
    return { ok: false, code: 'member_inactive', message: 'This member is not active.' };
  }
  if (item.deletedAt) {
    return { ok: false, code: 'item_deleted', message: 'This item has been removed from the catalogue.' };
  }
  if (item.status !== 'available') {
    return { ok: false, code: 'item_unavailable', message: `This copy is currently ${item.status.replace('_', ' ')}.` };
  }
  const settings = await getSettings(db);
  const rule = settings.loanRules[member.memberType][item.itemType];
  if (rule.periodDays === 0 || rule.loanLimit === 0 && item.itemType !== 'class_set') {
    return { ok: false, code: 'not_lendable', message: 'This item type cannot be borrowed by this member type.' };
  }
  const active = await activeLoansForMember(db, member.id);
  if (active.length >= rule.loanLimit) {
    return { ok: false, code: 'loan_limit_reached', message: `Loan limit reached (${rule.loanLimit}).` };
  }
  const overdue = active.filter((l) => l.dueDate < now);
  if (settings.blockCheckoutIfOverdue && overdue.length > 0) {
    return { ok: false, code: 'has_overdue', message: 'This member has overdue items.' };
  }
  if (overdue.length > settings.maxOverdueItemsAllowed) {
    return { ok: false, code: 'too_many_overdue', message: 'This member has too many overdue items.' };
  }
  return { ok: true };
}

async function appendEvent(
  db: NoolagamDB,
  partial: Omit<LoanEvent, 'id' | 'ts' | 'deviceId'>,
): Promise<LoanEvent> {
  const event: LoanEvent = { ...partial, id: newId(), ts: Date.now(), deviceId: getDeviceId() };
  await db.loanEvents.add(event);
  return event;
}

export async function checkout(
  db: NoolagamDB,
  params: { memberId: string; itemId: string; actorStaffId?: string },
  now: number = Date.now(),
): Promise<Loan> {
  const [member, item] = await Promise.all([db.members.get(params.memberId), db.items.get(params.itemId)]);
  if (!member) throw new LendingError('member_not_found', 'Member not found.');
  if (!item) throw new LendingError('item_not_found', 'Item not found.');

  const check = await checkCheckoutAllowed(db, member, item, now);
  if (!check.ok) throw new LendingError(check.code!, check.message!);

  const settings = await getSettings(db);
  const rule = settings.loanRules[member.memberType][item.itemType];
  const dueDate = dayjs(now).add(rule.periodDays, 'day').endOf('day').valueOf();
  const loanId = newId();

  await db.transaction('rw', db.loans, db.items, db.loanEvents, db.reservations, async () => {
    // Re-check item status inside the transaction to guard against a race
    // between two near-simultaneous checkouts on the same device/session.
    const freshItem = await db.items.get(item.id);
    if (!freshItem || freshItem.status !== 'available') {
      throw new LendingError('item_unavailable', 'This copy is no longer available.');
    }
    const loan: Loan = {
      id: loanId,
      itemId: item.id,
      memberId: member.id,
      status: 'active',
      checkoutAt: now,
      dueDate,
      renewalCount: 0,
      updatedAt: now,
    };
    await db.loans.add(loan);
    await db.items.update(item.id, { status: 'on_loan', updatedAt: now });
    await appendEvent(db, {
      type: 'checkout',
      itemId: item.id,
      memberId: member.id,
      loanId,
      dueDate,
      actorStaffId: params.actorStaffId,
    });
  });

  await recordAudit(db, { action: 'checkout', entityType: 'loan', entityId: loanId, actorStaffId: params.actorStaffId });
  return (await db.loans.get(loanId))!;
}

export interface ReturnResult {
  loan: Loan;
  wasOverdue: boolean;
  nextReservationMemberId?: string;
}

export async function returnItem(
  db: NoolagamDB,
  params: { itemId: string; actorStaffId?: string; note?: string },
  now: number = Date.now(),
): Promise<ReturnResult> {
  const activeLoan = await db.loans.where({ itemId: params.itemId, status: 'active' }).first();
  if (!activeLoan) throw new LendingError('no_active_loan', 'This item is not currently on loan.');

  const settings = await getSettings(db);
  const wasOverdue = activeLoan.dueDate < now;
  const unlinkAt = now + settings.retentionDays * 24 * 60 * 60 * 1000;

  let nextReservationMemberId: string | undefined;

  await db.transaction('rw', db.loans, db.items, db.loanEvents, db.reservations, async () => {
    await db.loans.update(activeLoan.id, {
      status: 'returned',
      returnedAt: now,
      borrowerUnlinkAt: unlinkAt,
      updatedAt: now,
    });
    const nextReservation = await db.reservations.where({ status: 'queued' }).sortBy('queuePosition');
    const item = await db.items.get(params.itemId);
    const biblioId = item?.biblioId;
    const waiting = biblioId ? nextReservation.find((r) => r.biblioId === biblioId) : undefined;
    if (waiting) {
      await db.reservations.update(waiting.id, { status: 'ready', readyAt: now });
      await db.items.update(params.itemId, { status: 'reserved', updatedAt: now });
      nextReservationMemberId = waiting.memberId;
    } else {
      await db.items.update(params.itemId, { status: 'available', updatedAt: now });
    }
    await appendEvent(db, {
      type: 'return',
      itemId: params.itemId,
      memberId: activeLoan.memberId,
      loanId: activeLoan.id,
      note: params.note,
      actorStaffId: params.actorStaffId,
    });
  });

  await recordAudit(db, { action: 'return', entityType: 'loan', entityId: activeLoan.id, actorStaffId: params.actorStaffId });
  return { loan: (await db.loans.get(activeLoan.id))!, wasOverdue, nextReservationMemberId };
}

export async function renew(
  db: NoolagamDB,
  params: { loanId: string; actorStaffId?: string },
  now: number = Date.now(),
): Promise<Loan> {
  const loan = await db.loans.get(params.loanId);
  if (!loan || loan.status !== 'active') throw new LendingError('no_active_loan', 'This loan is not active.');
  const item = await db.items.get(loan.itemId);
  const member = loan.memberId ? await db.members.get(loan.memberId) : undefined;
  if (!item || !member) throw new LendingError('not_found', 'Item or member not found.');

  const settings = await getSettings(db);
  const rule = settings.loanRules[member.memberType][item.itemType];
  if (loan.renewalCount >= rule.maxRenewals) {
    throw new LendingError('renewal_limit_reached', 'Maximum renewals reached for this item.');
  }
  const reservedByOther = await db.reservations.where({ biblioId: item.biblioId, status: 'queued' }).count();
  if (reservedByOther > 0) {
    throw new LendingError('reserved_by_other', 'Another member is waiting for this title.');
  }

  const dueDate = dayjs(Math.max(now, loan.dueDate)).add(rule.periodDays, 'day').endOf('day').valueOf();
  await db.loans.update(loan.id, { dueDate, renewalCount: loan.renewalCount + 1, updatedAt: now });
  await appendEvent(db, { type: 'renew', itemId: item.id, memberId: member.id, loanId: loan.id, dueDate, actorStaffId: params.actorStaffId });
  return (await db.loans.get(loan.id))!;
}

export async function markLost(db: NoolagamDB, params: { itemId: string; actorStaffId?: string; replacementCost?: number }, now = Date.now()) {
  const loan = await db.loans.where({ itemId: params.itemId, status: 'active' }).first();
  await db.items.update(params.itemId, { status: 'lost', updatedAt: now });
  if (loan) {
    await db.loans.update(loan.id, { status: 'lost', updatedAt: now });
    await appendEvent(db, { type: 'mark_lost', itemId: params.itemId, memberId: loan.memberId, loanId: loan.id, actorStaffId: params.actorStaffId });
  }
  await recordAudit(db, { action: 'mark_lost', entityType: 'item', entityId: params.itemId, actorStaffId: params.actorStaffId });
}

export async function markDamaged(db: NoolagamDB, params: { itemId: string; actorStaffId?: string; note?: string }, now = Date.now()) {
  const loan = await db.loans.where({ itemId: params.itemId, status: 'active' }).first();
  await db.items.update(params.itemId, { status: 'damaged', updatedAt: now, notes: params.note });
  if (loan) {
    await db.loans.update(loan.id, { status: 'damaged', updatedAt: now });
    await appendEvent(db, { type: 'mark_damaged', itemId: params.itemId, memberId: loan.memberId, loanId: loan.id, note: params.note, actorStaffId: params.actorStaffId });
  }
  await recordAudit(db, { action: 'mark_damaged', entityType: 'item', entityId: params.itemId, actorStaffId: params.actorStaffId });
}

export async function markFound(db: NoolagamDB, params: { itemId: string; actorStaffId?: string }, now = Date.now()) {
  await db.items.update(params.itemId, { status: 'available', updatedAt: now });
  await appendEvent(db, { type: 'mark_found', itemId: params.itemId, memberId: null, loanId: newId(), actorStaffId: params.actorStaffId });
  await recordAudit(db, { action: 'mark_found', entityType: 'item', entityId: params.itemId, actorStaffId: params.actorStaffId });
}

/** Bulk due-date extension, e.g. for a school holiday. */
export async function bulkExtendDueDates(
  db: NoolagamDB,
  params: { newDueDate: number; filterClassGroup?: string; actorStaffId?: string },
  now = Date.now(),
): Promise<number> {
  const activeLoans = await db.loans.where({ status: 'active' }).toArray();
  let count = 0;
  for (const loan of activeLoans) {
    if (params.filterClassGroup && loan.memberId) {
      const member = await db.members.get(loan.memberId);
      if (member?.classGroup !== params.filterClassGroup) continue;
    }
    if (loan.dueDate >= params.newDueDate) continue;
    await db.loans.update(loan.id, { dueDate: params.newDueDate, updatedAt: now });
    await appendEvent(db, { type: 'extend_due', itemId: loan.itemId, memberId: loan.memberId, loanId: loan.id, dueDate: params.newDueDate, actorStaffId: params.actorStaffId });
    count++;
  }
  return count;
}

/**
 * Loan-history retention: after `retentionDays` from return, drop the member
 * link from the loan record while keeping the anonymous item/date facts a
 * report needs. Run this periodically (see domain/scheduler.ts).
 */
export async function runRetentionUnlinkJob(db: NoolagamDB, now = Date.now()): Promise<number> {
  const due = await db.loans
    .where('borrowerUnlinkAt')
    .belowOrEqual(now)
    .filter((l) => l.memberId !== null && (l.status === 'returned' || l.status === 'lost' || l.status === 'damaged'))
    .toArray();
  for (const loan of due) {
    await db.loans.update(loan.id, { memberId: null, updatedAt: now });
    await appendEvent(db, { type: 'unlink_borrower', itemId: loan.itemId, memberId: null, loanId: loan.id });
  }
  return due.length;
}

export async function requestReservation(db: NoolagamDB, params: { biblioId: string; memberId: string }, now = Date.now()) {
  const existingCount = await db.reservations.where({ biblioId: params.biblioId, status: 'queued' }).count();
  const reservation = {
    id: newId(),
    biblioId: params.biblioId,
    memberId: params.memberId,
    status: 'queued' as const,
    requestedAt: now,
    queuePosition: existingCount + 1,
  };
  await db.reservations.add(reservation);
  await appendEvent(db, { type: 'reserve', itemId: '', memberId: params.memberId, loanId: newId() });
  return reservation;
}

export async function cancelReservation(db: NoolagamDB, reservationId: string, now = Date.now()) {
  await db.reservations.update(reservationId, { status: 'cancelled', cancelledAt: now });
}

/**
 * Rebuilds the `loans` materialized view from scratch by replaying the full
 * `loanEvents` log in order. The event log is the source of truth; `loans`
 * is just a cache for fast "current loans" queries, so after a sync pulls in
 * another device's events, this is how the local projection catches up
 * (including loans that were never opened on this device at all).
 */
export async function rebuildLoansProjection(db: NoolagamDB): Promise<void> {
  const events = await db.loanEvents.orderBy('ts').toArray();
  const byLoanId = new Map<string, LoanEvent[]>();
  for (const event of events) {
    if (!byLoanId.has(event.loanId)) byLoanId.set(event.loanId, []);
    byLoanId.get(event.loanId)!.push(event);
  }

  const loans: Loan[] = [];
  for (const [loanId, loanEvents] of byLoanId) {
    const checkoutEvent = loanEvents.find((e) => e.type === 'checkout');
    if (!checkoutEvent) continue; // standalone events (e.g. mark_found) carry no loan of their own

    const loan: Loan = {
      id: loanId,
      itemId: checkoutEvent.itemId,
      memberId: checkoutEvent.memberId,
      status: 'active',
      checkoutAt: checkoutEvent.ts,
      dueDate: checkoutEvent.dueDate ?? checkoutEvent.ts,
      renewalCount: 0,
      classSetId: checkoutEvent.classSetId,
      updatedAt: checkoutEvent.ts,
    };

    for (const event of loanEvents) {
      if (event === checkoutEvent) continue;
      loan.updatedAt = event.ts;
      switch (event.type) {
        case 'renew':
          loan.dueDate = event.dueDate ?? loan.dueDate;
          loan.renewalCount += 1;
          break;
        case 'return':
          loan.status = 'returned';
          loan.returnedAt = event.ts;
          break;
        case 'mark_lost':
          loan.status = 'lost';
          break;
        case 'mark_damaged':
          loan.status = 'damaged';
          break;
        case 'extend_due':
          loan.dueDate = event.dueDate ?? loan.dueDate;
          break;
        case 'unlink_borrower':
          loan.memberId = null;
          break;
        default:
          break;
      }
    }
    loans.push(loan);
  }

  await db.transaction('rw', db.loans, async () => {
    await db.loans.clear();
    if (loans.length) await db.loans.bulkAdd(loans);
  });
}
