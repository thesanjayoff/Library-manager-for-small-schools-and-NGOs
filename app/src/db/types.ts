// Core data model. See README.md "Data model" section for the reasoning
// behind separating bibliographic records from items, and loans from events.

export type ID = string;

export type MemberType = 'student' | 'teacher' | 'volunteer' | 'community';
export type MemberStatus = 'active' | 'inactive' | 'graduated';
export type StaffRole = 'librarian' | 'volunteer' | 'teacher' | 'readonly';
export type ItemStatus = 'available' | 'on_loan' | 'reserved' | 'lost' | 'damaged' | 'withdrawn';
export type ItemType = 'standard' | 'reference' | 'short_loan' | 'class_set';
export type AcquisitionSource = 'purchase' | 'donation';
export type AgeBand = 'early_reader' | '6_8' | '9_12' | 'teens' | 'adult' | 'all_ages';

export interface BiblioRecord {
  id: ID;
  titleEn?: string;
  titleTa?: string;
  subtitleEn?: string;
  subtitleTa?: string;
  authors: string[]; // free text, may mix scripts
  translator?: string;
  publisher?: string;
  year?: number;
  edition?: string;
  isbn?: string; // normalized ISBN-13 where possible
  language: string; // ISO 639-ish code: 'ta', 'en', 'ta-en', etc.
  subjects: string[];
  genreTags: string[];
  ageBand?: AgeBand;
  series?: string;
  pages?: number;
  description?: string;
  coverImageKey?: string; // key into the `assets` table (blob store)
  coverCredit?: string; // licence/attribution note for fetched covers
  shelfLocation?: string;
  classificationCode?: string; // simplified Dewey-like or friendly genre scheme
  price?: number;
  notes?: string;
  internalCode?: string; // generated code for no-ISBN items, printed on label
  /** lower-cased + transliterated tokens used for fast offline search */
  searchTokens: string[];
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  /** per-field last-writer-wins metadata for sync merge + visible history */
  fieldUpdatedAt?: Partial<Record<string, number>>;
}

export interface Item {
  id: ID;
  biblioId: ID;
  barcode: string; // unique item barcode
  accessionNumber?: string;
  shelfLocation?: string;
  condition?: 'new' | 'good' | 'worn' | 'damaged';
  acquisitionSource: AcquisitionSource;
  donorName?: string;
  price?: number;
  status: ItemStatus;
  itemType: ItemType;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  fieldUpdatedAt?: Partial<Record<string, number>>;
}

export interface Member {
  id: ID;
  name: string;
  nameTa?: string;
  memberType: MemberType;
  classGroup?: string;
  barcode: string;
  guardianName?: string;
  guardianPhone?: string;
  status: MemberStatus;
  consentReadingHistory: boolean; // explicit school-enabled opt, default false
  joinedAt: number;
  archivedAt?: number | null;
  piiRemovedAt?: number | null; // when name/contact were scrubbed after archive-retention
  searchTokens: string[];
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  fieldUpdatedAt?: Partial<Record<string, number>>;
}

export type LoanEventType =
  | 'checkout'
  | 'return'
  | 'renew'
  | 'reserve'
  | 'cancel_reserve'
  | 'fulfil_reserve'
  | 'mark_lost'
  | 'mark_damaged'
  | 'mark_found'
  | 'extend_due'
  | 'unlink_borrower'
  | 'class_set_checkout'
  | 'class_set_return';

/** Append-only. Never updated or deleted — the source of truth for circulation history. */
export interface LoanEvent {
  id: ID;
  ts: number;
  type: LoanEventType;
  itemId: ID;
  memberId: ID | null;
  loanId: ID; // groups checkout..return as one loan
  dueDate?: number;
  note?: string;
  actorStaffId?: ID;
  deviceId: string;
  classSetId?: ID;
}

export type LoanStatus = 'active' | 'returned' | 'lost' | 'damaged';

/** Materialized projection of the event log for fast "current loans" queries. */
export interface Loan {
  id: ID; // == loanId in LoanEvent
  itemId: ID;
  memberId: ID | null; // nulled out after retention window
  status: LoanStatus;
  checkoutAt: number;
  dueDate: number;
  returnedAt?: number;
  renewalCount: number;
  classSetId?: ID;
  borrowerUnlinkAt?: number; // scheduled anonymization time
  updatedAt: number;
}

export type ReservationStatus = 'queued' | 'ready' | 'fulfilled' | 'cancelled';

export interface Reservation {
  id: ID;
  biblioId: ID;
  memberId: ID;
  status: ReservationStatus;
  requestedAt: number;
  readyAt?: number;
  fulfilledAt?: number;
  cancelledAt?: number;
  queuePosition: number;
}

export interface BookRequest {
  id: ID;
  titleText: string;
  requestedByMemberId?: ID;
  requestedAt: number;
  notes?: string;
  status: 'open' | 'acquired' | 'declined';
}

export interface ClassSet {
  id: ID;
  teacherMemberId: ID;
  classGroup: string;
  itemIds: ID[];
  checkedOutAt: number;
  dueDate: number;
  returnedItemIds: ID[];
  returnedAt?: number;
}

export interface Fine {
  id: ID;
  loanId: ID;
  memberId: ID;
  amount: number;
  reason: 'overdue' | 'lost' | 'damaged';
  status: 'open' | 'forgiven' | 'paid';
  createdAt: number;
  resolvedAt?: number;
  receiptNo?: string;
}

export type MetadataSource = 'open_library' | 'google_books' | 'manual' | 'local_dump';

export interface MetadataCacheEntry {
  isbn: string;
  source: MetadataSource;
  found: boolean;
  raw: unknown;
  fetchedAt: number;
}

export interface StaffUser {
  id: ID;
  name: string;
  role: StaffRole;
  pinHash: string; // salted hash, see src/domain/auth.ts
  salt: string;
  recoveryCode?: string; // for PIN reset without email, shown once at creation
  active: boolean;
  createdAt: number;
}

export interface AuditLogEntry {
  id: ID;
  ts: number;
  actorStaffId?: ID;
  action: string; // e.g. 'delete_record', 'export_data', 'change_setting'
  entityType?: string;
  entityId?: string;
  details?: string;
}

export interface ChangeLogEntry {
  id: ID;
  ts: number;
  entityType: 'biblio' | 'item' | 'member';
  entityId: ID;
  field: string;
  oldValue: unknown;
  newValue: unknown;
  deviceId: string;
  actorStaffId?: ID;
}

export interface BackupLogEntry {
  id: ID;
  ts: number;
  type: 'auto' | 'manual';
  sizeBytes: number;
  recordCounts: Record<string, number>;
}

export interface StocktakeScan {
  id: ID;
  stocktakeId: ID;
  barcode: string;
  ts: number;
  result: 'found' | 'misshelved' | 'unknown' | 'duplicate';
}

export interface Stocktake {
  id: ID;
  shelfScope?: string;
  startedAt: number;
  finishedAt?: number;
  status: 'in_progress' | 'completed';
  summary?: {
    found: number;
    missing: number;
    misshelved: number;
    unknown: number;
    duplicates: number;
  };
}

export interface AssetBlob {
  key: string;
  blob: Blob;
  mime: string;
  createdAt: number;
}

export interface SyncConflict {
  id: ID;
  entityType: 'biblio' | 'item' | 'member' | 'loan';
  entityId: ID;
  localValue: unknown;
  remoteValue: unknown;
  detectedAt: number;
  resolvedAt?: number;
  resolution?: 'kept_local' | 'kept_remote' | 'merged';
}

export const DEFAULT_LOAN_RULES: Record<MemberType, Record<ItemType, { periodDays: number; maxRenewals: number; loanLimit: number }>> = {
  student: {
    standard: { periodDays: 14, maxRenewals: 2, loanLimit: 3 },
    reference: { periodDays: 0, maxRenewals: 0, loanLimit: 0 },
    short_loan: { periodDays: 3, maxRenewals: 0, loanLimit: 1 },
    class_set: { periodDays: 14, maxRenewals: 1, loanLimit: 0 },
  },
  teacher: {
    standard: { periodDays: 30, maxRenewals: 3, loanLimit: 10 },
    reference: { periodDays: 0, maxRenewals: 0, loanLimit: 0 },
    short_loan: { periodDays: 7, maxRenewals: 1, loanLimit: 3 },
    class_set: { periodDays: 21, maxRenewals: 2, loanLimit: 5 },
  },
  volunteer: {
    standard: { periodDays: 21, maxRenewals: 2, loanLimit: 5 },
    reference: { periodDays: 0, maxRenewals: 0, loanLimit: 0 },
    short_loan: { periodDays: 7, maxRenewals: 1, loanLimit: 2 },
    class_set: { periodDays: 21, maxRenewals: 1, loanLimit: 0 },
  },
  community: {
    standard: { periodDays: 14, maxRenewals: 1, loanLimit: 2 },
    reference: { periodDays: 0, maxRenewals: 0, loanLimit: 0 },
    short_loan: { periodDays: 3, maxRenewals: 0, loanLimit: 1 },
    class_set: { periodDays: 0, maxRenewals: 0, loanLimit: 0 },
  },
};
