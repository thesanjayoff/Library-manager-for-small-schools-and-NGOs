import Dexie, { type EntityTable } from 'dexie';
import { DB_NAME } from '../config';
import type {
  AssetBlob,
  AuditLogEntry,
  BackupLogEntry,
  BiblioRecord,
  BookRequest,
  ChangeLogEntry,
  ClassSet,
  Fine,
  Item,
  Loan,
  LoanEvent,
  Member,
  MetadataCacheEntry,
  Reservation,
  StaffUser,
  Stocktake,
  StocktakeScan,
  SyncConflict,
} from './types';

export interface SettingsRow {
  key: string;
  value: unknown;
}

export class NoolagamDB extends Dexie {
  biblios!: EntityTable<BiblioRecord, 'id'>;
  items!: EntityTable<Item, 'id'>;
  members!: EntityTable<Member, 'id'>;
  loanEvents!: EntityTable<LoanEvent, 'id'>;
  loans!: EntityTable<Loan, 'id'>;
  reservations!: EntityTable<Reservation, 'id'>;
  bookRequests!: EntityTable<BookRequest, 'id'>;
  classSets!: EntityTable<ClassSet, 'id'>;
  fines!: EntityTable<Fine, 'id'>;
  metadataCache!: EntityTable<MetadataCacheEntry, 'isbn'>;
  staff!: EntityTable<StaffUser, 'id'>;
  auditLog!: EntityTable<AuditLogEntry, 'id'>;
  changeLog!: EntityTable<ChangeLogEntry, 'id'>;
  backupLog!: EntityTable<BackupLogEntry, 'id'>;
  stocktakes!: EntityTable<Stocktake, 'id'>;
  stocktakeScans!: EntityTable<StocktakeScan, 'id'>;
  assets!: EntityTable<AssetBlob, 'key'>;
  syncConflicts!: EntityTable<SyncConflict, 'id'>;
  settings!: EntityTable<SettingsRow, 'key'>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(1).stores({
      biblios: 'id, isbn, updatedAt, deletedAt, *searchTokens',
      items: 'id, biblioId, barcode, accessionNumber, status, updatedAt, deletedAt',
      members: 'id, barcode, memberType, classGroup, status, updatedAt, deletedAt, *searchTokens',
      loanEvents: 'id, loanId, itemId, memberId, ts, type, [itemId+type]',
      loans: 'id, itemId, memberId, status, dueDate, borrowerUnlinkAt, updatedAt, [memberId+status], [itemId+status]',
      reservations: 'id, biblioId, memberId, status, requestedAt',
      bookRequests: 'id, status, requestedAt',
      classSets: 'id, teacherMemberId, classGroup, checkedOutAt',
      fines: 'id, loanId, memberId, status, createdAt',
      metadataCache: 'isbn, source, fetchedAt',
      staff: 'id, name, role, active',
      auditLog: 'id, ts, actorStaffId, action',
      changeLog: 'id, ts, entityType, entityId',
      backupLog: 'id, ts, type',
      stocktakes: 'id, startedAt, status',
      stocktakeScans: 'id, stocktakeId, barcode, ts, [stocktakeId+barcode]',
      assets: 'key',
      syncConflicts: 'id, entityType, entityId, detectedAt, resolvedAt',
      settings: 'key',
    });
  }
}

let dbInstance: NoolagamDB | null = null;

/** Lazily-created singleton so tests can construct isolated DBs by name instead. */
export function getDb(): NoolagamDB {
  if (!dbInstance) dbInstance = new NoolagamDB();
  return dbInstance;
}

export function createTestDb(name: string): NoolagamDB {
  return new NoolagamDB(name);
}
