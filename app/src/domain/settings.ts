import type { NoolagamDB } from '../db/schema';
import { DEFAULT_CONTACT_EMAIL, DEFAULT_RETENTION_DAYS } from '../config';
import { DEFAULT_LOAN_RULES, type ItemType, type MemberType } from '../db/types';

export interface LoanRule {
  periodDays: number;
  maxRenewals: number;
  loanLimit: number;
}

export interface AppSettings {
  language: 'en' | 'ta';
  finesEnabled: boolean;
  fineAmountPerDay: number;
  fineCapAmount: number;
  fineGraceDays: number;
  blockCheckoutIfOverdue: boolean;
  maxOverdueItemsAllowed: number;
  retentionDays: number;
  contactEmail: string;
  googleBooksApiKey?: string;
  syncServerUrl?: string;
  syncKey?: string;
  lastSyncedAt?: number;
  classificationScheme: 'dewey_lite' | 'genre';
  loanRules: Record<MemberType, Record<ItemType, LoanRule>>;
  kioskEnabled: boolean;
  encryptionEnabled: boolean;
  dbPassphraseHint?: string;
  setupCompletedAt?: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  finesEnabled: false,
  fineAmountPerDay: 1,
  fineCapAmount: 50,
  fineGraceDays: 2,
  blockCheckoutIfOverdue: false,
  maxOverdueItemsAllowed: 999,
  retentionDays: DEFAULT_RETENTION_DAYS,
  contactEmail: DEFAULT_CONTACT_EMAIL,
  classificationScheme: 'genre',
  loanRules: DEFAULT_LOAN_RULES,
  kioskEnabled: false,
  encryptionEnabled: false,
};

const SETTINGS_KEY = 'app_settings';

export async function getSettings(db: NoolagamDB): Promise<AppSettings> {
  const row = await db.settings.get(SETTINGS_KEY);
  if (!row) return DEFAULT_SETTINGS;
  return { ...DEFAULT_SETTINGS, ...(row.value as Partial<AppSettings>) };
}

export async function saveSettings(db: NoolagamDB, patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings(db);
  const next = { ...current, ...patch };
  await db.settings.put({ key: SETTINGS_KEY, value: next });
  return next;
}
