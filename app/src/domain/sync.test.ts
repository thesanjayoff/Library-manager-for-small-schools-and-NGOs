import { describe, expect, it } from 'vitest';
import type { LoanEvent } from '../db/types';
import { detectConcurrentCheckoutConflicts, mergeLoanEventLogs, mergeRecords, type Syncable } from './sync';

interface TestBiblio extends Syncable {
  titleEn?: string;
  price?: number;
  shelfLocation?: string;
}

describe('mergeRecords (field-level LWW)', () => {
  it('keeps both independent edits from two devices instead of one clobbering the other', () => {
    const base: TestBiblio = { id: 'b1', titleEn: 'Base Title', price: 100, shelfLocation: 'A1', updatedAt: 1000, fieldUpdatedAt: { titleEn: 1000, price: 1000, shelfLocation: 1000 } };
    const deviceA: TestBiblio = { ...base, price: 150, updatedAt: 2000, fieldUpdatedAt: { ...base.fieldUpdatedAt, price: 2000 } };
    const deviceB: TestBiblio = { ...base, shelfLocation: 'B2', updatedAt: 2500, fieldUpdatedAt: { ...base.fieldUpdatedAt, shelfLocation: 2500 } };

    const { merged, changedFields } = mergeRecords(deviceA, deviceB);
    expect(merged.price).toBe(150); // Device A's edit survives
    expect(merged.shelfLocation).toBe('B2'); // Device B's edit survives too
    expect(changedFields).toContain('shelfLocation');
  });

  it('picks the later edit when the same field changed on both devices', () => {
    const base: TestBiblio = { id: 'b1', titleEn: 'Old', updatedAt: 1000, fieldUpdatedAt: { titleEn: 1000 } };
    const deviceA: TestBiblio = { ...base, titleEn: 'Device A Title', updatedAt: 3000, fieldUpdatedAt: { titleEn: 3000 } };
    const deviceB: TestBiblio = { ...base, titleEn: 'Device B Title', updatedAt: 5000, fieldUpdatedAt: { titleEn: 5000 } };

    const { merged, changedFields } = mergeRecords(deviceA, deviceB);
    expect(merged.titleEn).toBe('Device B Title'); // later timestamp wins
    expect(changedFields).toContain('titleEn');
  });

  it('flags a true conflict when both sides changed the same field at the exact same timestamp', () => {
    const base: TestBiblio = { id: 'b1', titleEn: 'Old', updatedAt: 1000, fieldUpdatedAt: { titleEn: 1000 } };
    const deviceA: TestBiblio = { ...base, titleEn: 'A wins?', updatedAt: 2000, fieldUpdatedAt: { titleEn: 2000 } };
    const deviceB: TestBiblio = { ...base, titleEn: 'B wins?', updatedAt: 2000, fieldUpdatedAt: { titleEn: 2000 } };

    const { conflictFields } = mergeRecords(deviceA, deviceB);
    expect(conflictFields).toContain('titleEn');
  });

  it('treats identical values as no change, even with different timestamps', () => {
    const base: TestBiblio = { id: 'b1', titleEn: 'Same', updatedAt: 1000, fieldUpdatedAt: { titleEn: 1000 } };
    const other: TestBiblio = { id: 'b1', titleEn: 'Same', updatedAt: 9000, fieldUpdatedAt: { titleEn: 9000 } };
    const { changedFields, conflictFields } = mergeRecords(base, other);
    expect(changedFields).toEqual([]);
    expect(conflictFields).toEqual([]);
  });
});

function ev(partial: Partial<LoanEvent>): LoanEvent {
  return { id: partial.id ?? Math.random().toString(36), ts: 0, type: 'checkout', itemId: 'item1', memberId: 'm1', loanId: 'loan1', deviceId: 'dev1', ...partial };
}

describe('mergeLoanEventLogs', () => {
  it('deduplicates events seen by both devices and sorts by time', () => {
    const shared = ev({ id: 'e1', ts: 100 });
    const localOnly = ev({ id: 'e2', ts: 300 });
    const remoteOnly = ev({ id: 'e3', ts: 200 });
    const merged = mergeLoanEventLogs([shared, localOnly], [shared, remoteOnly]);
    expect(merged.map((e) => e.id)).toEqual(['e1', 'e3', 'e2']);
  });
});

describe('detectConcurrentCheckoutConflicts', () => {
  it('flags two different loans opening on the same item before either closes', () => {
    const events: LoanEvent[] = [
      ev({ id: 'e1', ts: 100, type: 'checkout', itemId: 'item1', loanId: 'loanA', deviceId: 'devA' }),
      ev({ id: 'e2', ts: 200, type: 'checkout', itemId: 'item1', loanId: 'loanB', deviceId: 'devB' }),
    ];
    const conflicts = detectConcurrentCheckoutConflicts(events);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ itemId: 'item1', firstLoanId: 'loanA', secondLoanId: 'loanB' });
  });

  it('does not flag a normal checkout -> return -> checkout sequence', () => {
    const events: LoanEvent[] = [
      ev({ id: 'e1', ts: 100, type: 'checkout', itemId: 'item1', loanId: 'loanA' }),
      ev({ id: 'e2', ts: 200, type: 'return', itemId: 'item1', loanId: 'loanA' }),
      ev({ id: 'e3', ts: 300, type: 'checkout', itemId: 'item1', loanId: 'loanB' }),
    ];
    expect(detectConcurrentCheckoutConflicts(events)).toHaveLength(0);
  });

  it('is unaffected by event order in the input array (sorts internally by ts)', () => {
    const events: LoanEvent[] = [
      ev({ id: 'e2', ts: 200, type: 'checkout', itemId: 'item1', loanId: 'loanB' }),
      ev({ id: 'e1', ts: 100, type: 'checkout', itemId: 'item1', loanId: 'loanA' }),
    ];
    const conflicts = detectConcurrentCheckoutConflicts(events);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].firstLoanId).toBe('loanA');
  });
});
