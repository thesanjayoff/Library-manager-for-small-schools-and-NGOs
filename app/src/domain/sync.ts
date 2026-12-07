import type { LoanEvent } from '../db/types';

export interface Syncable {
  id: string;
  updatedAt: number;
  /** Shared, immutable baseline both sides agree on — used as the merge fallback below. */
  createdAt?: number;
  fieldUpdatedAt?: Partial<Record<string, number>>;
}

export interface MergeResult<T> {
  merged: T;
  changedFields: string[];
  /** Fields where both sides changed at the exact same millisecond with different values — needs a human. */
  conflictFields: string[];
}

/**
 * Field-by-field last-writer-wins merge for a catalogue/member record edited
 * on two devices while offline.
 *
 * A field with no per-field timestamp of its own (e.g. set only at creation,
 * never individually edited) falls back to `createdAt`, NOT `updatedAt`: the
 * two devices share the same `createdAt`, but `updatedAt` is the whole
 * record's timestamp, which a LATER edit to some unrelated field on the same
 * device also bumps. Falling back to `updatedAt` would make a field that
 * device never touched look "just changed," letting it wrongly beat a
 * genuine explicit edit to that same field made on the other device — this
 * was caught by the evaluation harness (src/eval), not by a unit test, since
 * the unit tests happened to always set fieldUpdatedAt for every field they
 * used. `createdAt` is optional only for backward compatibility with a
 * record that predates this field; `updatedAt` remains the last-resort
 * fallback for that case alone.
 */
export function mergeRecords<T extends Syncable>(local: T, remote: T): MergeResult<T> {
  if (local.id !== remote.id) throw new Error('Cannot merge records with different ids');
  const merged: Record<string, unknown> = { ...(local as Record<string, unknown>) };
  const changedFields: string[] = [];
  const conflictFields: string[] = [];
  const fieldUpdatedAt: Partial<Record<string, number>> = { ...(local.fieldUpdatedAt ?? {}) };

  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  for (const key of keys) {
    if (key === 'id' || key === 'fieldUpdatedAt' || key === 'updatedAt') continue;
    const localValue = (local as Record<string, unknown>)[key];
    const remoteValue = (remote as Record<string, unknown>)[key];
    if (JSON.stringify(localValue) === JSON.stringify(remoteValue)) continue;

    const localTs = local.fieldUpdatedAt?.[key] ?? local.createdAt ?? local.updatedAt;
    const remoteTs = remote.fieldUpdatedAt?.[key] ?? remote.createdAt ?? remote.updatedAt;

    if (localTs === remoteTs) {
      conflictFields.push(key);
      // Keep local value until a human resolves it, but record the conflict.
      continue;
    }
    if (remoteTs > localTs) {
      merged[key] = remoteValue;
      fieldUpdatedAt[key] = remoteTs;
      changedFields.push(key);
    }
  }
  merged.updatedAt = Math.max(local.updatedAt, remote.updatedAt);
  merged.fieldUpdatedAt = fieldUpdatedAt;
  return { merged: merged as T, changedFields, conflictFields };
}

/** Append-only event logs union trivially: dedupe by id (both devices may have synced the same event before), then order by time. */
export function mergeLoanEventLogs(local: LoanEvent[], remote: LoanEvent[]): LoanEvent[] {
  const byId = new Map<string, LoanEvent>();
  for (const e of [...local, ...remote]) byId.set(e.id, e);
  return Array.from(byId.values()).sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
}

export interface ConcurrentCheckoutConflict {
  itemId: string;
  firstLoanId: string;
  secondLoanId: string;
  detectedAt: number;
}

/**
 * The one case field-level merge can't fix: two devices, offline, both lend
 * the *same physical copy* to different members before either syncs. Walks
 * the merged, time-ordered event log per item and flags it the moment a
 * second "checkout" opens while the first is still open — the librarian then
 * resolves by hand (who actually has the book).
 */
export function detectConcurrentCheckoutConflicts(events: LoanEvent[]): ConcurrentCheckoutConflict[] {
  const openLoanByItem = new Map<string, string>(); // itemId -> open loanId
  const conflicts: ConcurrentCheckoutConflict[] = [];
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  for (const event of sorted) {
    if (event.type === 'checkout') {
      const open = openLoanByItem.get(event.itemId);
      if (open && open !== event.loanId) {
        conflicts.push({ itemId: event.itemId, firstLoanId: open, secondLoanId: event.loanId, detectedAt: event.ts });
      } else {
        openLoanByItem.set(event.itemId, event.loanId);
      }
    } else if (['return', 'mark_lost', 'mark_damaged'].includes(event.type)) {
      if (openLoanByItem.get(event.itemId) === event.loanId) {
        openLoanByItem.delete(event.itemId);
      }
    }
  }
  return conflicts;
}
