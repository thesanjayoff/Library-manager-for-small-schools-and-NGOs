import dayjs from 'dayjs';
import type { NoolagamDB } from '../db/schema';
import { addItem, createBiblio, nextInternalCode } from '../domain/catalogue';
import { createMember } from '../domain/members';
import { checkout, returnItem } from '../domain/lending';
import { createStaffUser } from '../domain/auth';
import { finishStocktake, scanDuringStocktake, startStocktake } from '../domain/stocktake';
import { romanToTamil } from '../domain/text';
import { intBetween, makeRng, pick, pickMany } from './rng';
import {
  CLASS_GROUPS,
  DONOR_NAMES,
  ENGLISH_AUTHORS,
  ENGLISH_NOUNS,
  ENGLISH_TITLE_TEMPLATES,
  ENGLISH_VERBS,
  FIRST_NAMES_TA_ROMAN,
  GENRE_TAGS,
  LAST_NAMES,
  PLACES,
  PUBLISHERS,
  SUBJECTS,
  TAMIL_AUTHORS,
  TAMIL_TITLE_PARTS_1,
  TAMIL_TITLE_PARTS_2,
} from './wordBanks';
import type { AgeBand, ItemType, MemberType } from '../db/types';

const AGE_BANDS: AgeBand[] = ['early_reader', '6_8', '9_12', 'teens', 'adult'];

function fakeIsbn13(rng: () => number): string {
  const digits = Array.from({ length: 12 }, () => intBetween(rng, 0, 9));
  const sum = digits.reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 1 : 3), 0);
  const check = (10 - (sum % 10)) % 10;
  return ['978', ...digits.slice(3)].join('').slice(0, 12) + check; // plausible-looking, not a real registered ISBN
}

function englishTitle(rng: () => number): string {
  const template = pick(rng, ENGLISH_TITLE_TEMPLATES);
  return template
    .replace('{noun2}', pick(rng, ENGLISH_NOUNS))
    .replace('{noun}', pick(rng, ENGLISH_NOUNS))
    .replace('{place}', pick(rng, PLACES))
    .replace('{verb}', pick(rng, ENGLISH_VERBS));
}

function tamilTitle(rng: () => number): string {
  return `${pick(rng, TAMIL_TITLE_PARTS_1)} ${pick(rng, TAMIL_TITLE_PARTS_2)}`;
}

export interface DemoProgress {
  stage: string;
  done: number;
  total: number;
}

/**
 * Seeds a believable school library: ~400 titles (English + Tamil, some
 * without ISBNs), ~150 members across 8 classes, a month of lending history
 * including overdue examples, and one completed stocktake — so the app is
 * immediately useful on first run without any real library's data.
 */
export interface DemoDataOptions {
  totalTitles?: number;
  totalMembers?: number;
  days?: number;
  seed?: number;
}

export async function seedDemoData(db: NoolagamDB, onProgress?: (p: DemoProgress) => void, options: DemoDataOptions = {}): Promise<void> {
  const rng = makeRng(options.seed ?? 20261207);
  const now = Date.now();

  // --- Staff ---
  await createStaffUser(db, { name: 'Demo Librarian', role: 'librarian', pin: '1234' });
  onProgress?.({ stage: 'staff', done: 1, total: 1 });

  // --- Catalogue: ~400 biblio records, each with 1-3 copies ---
  const TOTAL_TITLES = options.totalTitles ?? 400;
  const biblioIds: string[] = [];
  for (let i = 0; i < TOTAL_TITLES; i++) {
    const isTamil = rng() < 0.45;
    const hasIsbn = rng() < 0.7; // ~30% have no ISBN, e.g. old/donated/regional books
    const titleEn = isTamil && rng() < 0.3 ? undefined : englishTitle(rng);
    const titleTa = isTamil ? tamilTitle(rng) : rng() < 0.15 ? romanToTamil('puththagam') : undefined;
    const authors = isTamil ? [pick(rng, TAMIL_AUTHORS)] : [pick(rng, ENGLISH_AUTHORS)];
    const year = intBetween(rng, 1998, 2025);
    const language = isTamil ? (titleEn ? 'ta-en' : 'ta') : 'en';
    const subjects = pickMany(rng, SUBJECTS, intBetween(rng, 1, 3));
    const genreTags = pickMany(rng, GENRE_TAGS, 1);
    const ageBand = pick(rng, AGE_BANDS);

    const biblio = await createBiblio(db, {
      titleEn,
      titleTa,
      authors,
      publisher: pick(rng, PUBLISHERS),
      year,
      isbn: hasIsbn ? fakeIsbn13(rng) : undefined,
      language,
      subjects,
      genreTags,
      ageBand,
      pages: intBetween(rng, 24, 320),
      shelfLocation: `${pick(rng, ['A', 'B', 'C', 'D'])}${intBetween(rng, 1, 6)}`,
    });
    biblioIds.push(biblio.id);

    if (!hasIsbn) {
      const internalCode = await nextInternalCode(db, language);
      await db.biblios.update(biblio.id, { internalCode });
    }

    const copies = intBetween(rng, 1, 3);
    for (let c = 0; c < copies; c++) {
      const isDonation = rng() < 0.25;
      const itemType: ItemType = rng() < 0.08 ? 'reference' : rng() < 0.1 ? 'short_loan' : 'standard';
      await addItem(db, {
        biblioId: biblio.id,
        barcode: `NL${String(i).padStart(4, '0')}${c}`,
        accessionNumber: `ACC-${year}-${String(i * 3 + c).padStart(5, '0')}`,
        shelfLocation: biblio.shelfLocation,
        condition: pick(rng, ['new', 'good', 'good', 'worn'] as const),
        acquisitionSource: isDonation ? 'donation' : 'purchase',
        donorName: isDonation ? pick(rng, DONOR_NAMES) : undefined,
        price: isDonation ? undefined : intBetween(rng, 60, 450),
        status: 'available',
        itemType,
      });
    }

    if (i % 40 === 0) onProgress?.({ stage: 'catalogue', done: i, total: TOTAL_TITLES });
  }
  onProgress?.({ stage: 'catalogue', done: TOTAL_TITLES, total: TOTAL_TITLES });

  // --- Members: 150 across 8 classes, plus a few teachers/volunteers ---
  const TOTAL_MEMBERS = options.totalMembers ?? 150;
  const memberIds: string[] = [];
  for (let i = 0; i < TOTAL_MEMBERS; i++) {
    const isStaffMember = i < 6; // first few are teachers/volunteers
    const memberType: MemberType = isStaffMember ? (i < 4 ? 'teacher' : 'volunteer') : 'student';
    const name = `${pick(rng, FIRST_NAMES_TA_ROMAN)} ${pick(rng, LAST_NAMES)}`;
    const member = await createMember(db, {
      name,
      memberType,
      classGroup: memberType === 'student' ? pick(rng, CLASS_GROUPS) : undefined,
      barcode: `MEM${String(i).padStart(4, '0')}`,
      guardianPhone: memberType === 'student' ? `+91 9${intBetween(rng, 100000000, 999999999)}` : undefined,
      status: 'active',
      consentReadingHistory: false,
      joinedAt: now - intBetween(rng, 30, 700) * 24 * 60 * 60 * 1000,
    });
    memberIds.push(member.id);
  }
  onProgress?.({ stage: 'members', done: TOTAL_MEMBERS, total: TOTAL_MEMBERS });

  // --- A month of lending history, including some overdue examples ---
  const DAYS = options.days ?? 30;
  let loansCreated = 0;
  for (let dayOffset = DAYS; dayOffset >= 1; dayOffset--) {
    const dayTs = now - dayOffset * 24 * 60 * 60 * 1000;
    const loansToday = intBetween(rng, 4, 14);
    for (let j = 0; j < loansToday; j++) {
      const availableItems = await db.items.where('status').equals('available').toArray();
      if (availableItems.length === 0) continue;
      const item = pick(rng, availableItems);
      const studentMembers = memberIds.slice(6); // skip teachers/volunteers for routine loans
      const memberId = pick(rng, studentMembers);
      try {
        const loan = await checkout(db, { memberId, itemId: item.id }, dayTs + intBetween(rng, 0, 6) * 60 * 60 * 1000);
        loansCreated++;
        // Most loans get returned within their period; some stay out (become
        // the "current loans" and overdue examples the lending/reminders
        // pages show).
        const outcome = rng();
        if (outcome < 0.75) {
          const returnDelay = intBetween(rng, 1, 13) * 24 * 60 * 60 * 1000;
          const returnTs = Math.min(loan.checkoutAt + returnDelay, now - 1000);
          if (returnTs > loan.checkoutAt) {
            await returnItem(db, { itemId: item.id }, returnTs);
          }
        }
        // else: left active — some of these will show as overdue since due
        // dates (14 days for students) will already have passed.
      } catch {
        // Loan rule blocked this random pairing (limit reached, etc.) — fine, just skip it.
      }
    }
    if (dayOffset % 5 === 0) onProgress?.({ stage: 'lending', done: DAYS - dayOffset, total: DAYS });
  }
  onProgress?.({ stage: 'lending', done: DAYS, total: DAYS });
  void loansCreated;

  // --- One completed stocktake for the Stocktake page to show history ---
  const stocktake = await startStocktake(db, undefined, now - 5 * 24 * 60 * 60 * 1000);
  const someItems = await db.items.limit(60).toArray();
  for (const item of pickMany(rng, someItems, 50)) {
    await scanDuringStocktake(db, stocktake.id, item.barcode, now - 5 * 24 * 60 * 60 * 1000 + intBetween(rng, 0, 3600_000));
  }
  await scanDuringStocktake(db, stocktake.id, 'NOT-A-REAL-BARCODE-DEMO', now - 5 * 24 * 60 * 60 * 1000);
  await finishStocktake(db, stocktake.id, now - 5 * 24 * 60 * 60 * 1000 + 4000_000);

  await db.settings.put({ key: 'demo_seeded_at', value: now });
  onProgress?.({ stage: 'done', done: 1, total: 1 });
}

export async function isDemoDataSeeded(db: NoolagamDB): Promise<boolean> {
  const row = await db.settings.get('demo_seeded_at');
  return !!row;
}
