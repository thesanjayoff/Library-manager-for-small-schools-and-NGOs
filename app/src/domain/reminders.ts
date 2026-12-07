import dayjs from 'dayjs';
import type { NoolagamDB } from '../db/schema';
import type { Loan } from '../db/types';

export interface DueItemGroup {
  classGroup: string;
  items: Array<{
    loanId: string;
    memberName: string;
    memberPhone?: string;
    title: string;
    dueDate: number;
    daysOverdue: number; // negative means not yet overdue
  }>;
}

/** Everything due within `windowDays` or already overdue, grouped by class for easy printing/sending. */
export async function dueSoonAndOverdue(db: NoolagamDB, windowDays = 7, now = Date.now()): Promise<DueItemGroup[]> {
  const horizon = now + windowDays * 24 * 60 * 60 * 1000;
  const loans = await db.loans.where('status').equals('active').and((l) => l.dueDate <= horizon).toArray();
  const groups = new Map<string, DueItemGroup>();
  for (const loan of loans) {
    if (!loan.memberId) continue;
    const member = await db.members.get(loan.memberId);
    if (!member) continue;
    const item = await db.items.get(loan.itemId);
    const biblio = item ? await db.biblios.get(item.biblioId) : undefined;
    const group = member.classGroup ?? 'Unassigned';
    if (!groups.has(group)) groups.set(group, { classGroup: group, items: [] });
    groups.get(group)!.items.push({
      loanId: loan.id,
      memberName: member.name,
      memberPhone: member.guardianPhone,
      title: biblio?.titleEn ?? biblio?.titleTa ?? '(unknown)',
      dueDate: loan.dueDate,
      daysOverdue: Math.floor((now - loan.dueDate) / (24 * 60 * 60 * 1000)),
    });
  }
  return Array.from(groups.values());
}

export type ReminderLanguage = 'en' | 'ta';

/** A respectful, editable reminder message — never shaming, never naming other borrowers. */
export function buildReminderMessage(
  params: { memberName: string; title: string; dueDate: number; daysOverdue: number; libraryName: string },
  language: ReminderLanguage,
): string {
  const dueStr = dayjs(params.dueDate).format('D MMM YYYY');
  if (params.daysOverdue > 0) {
    return language === 'ta'
      ? `வணக்கம் ${params.memberName}, "${params.title}" புத்தகத்தைத் திருப்பிக் கொடுக்க வேண்டிய தேதி (${dueStr}) கடந்துவிட்டது. வசதியான நேரத்தில் ${params.libraryName}-க்குத் திருப்பி அளிக்கவும். நன்றி!`
      : `Hi ${params.memberName}, "${params.title}" was due back on ${dueStr}. Please return it to ${params.libraryName} whenever convenient. Thank you!`;
  }
  return language === 'ta'
    ? `வணக்கம் ${params.memberName}, "${params.title}" புத்தகத்தை ${dueStr}-க்கு முன் ${params.libraryName}-க்குத் திருப்பி அளிக்கவும் என அன்புடன் நினைவூட்டுகிறோம். நன்றி!`
    : `Hi ${params.memberName}, a friendly reminder that "${params.title}" is due back at ${params.libraryName} by ${dueStr}. Thank you!`;
}

/** Opens the user's own WhatsApp app with a pre-filled, editable message — no provider account needed. */
export function buildWhatsAppLink(phone: string, message: string): string {
  const digitsOnly = phone.replace(/[^\d+]/g, '');
  return `https://wa.me/${digitsOnly.replace('+', '')}?text=${encodeURIComponent(message)}`;
}

export function buildSmsLink(phone: string, message: string): string {
  return `sms:${phone}?body=${encodeURIComponent(message)}`;
}

export function buildEmailLink(email: string, subject: string, message: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}

export interface PrintableOverdueSlip {
  memberName: string;
  classGroup?: string;
  items: Array<{ title: string; dueDate: number }>;
}

/** Groups active overdue loans per member, for a printable slip handed to the student or teacher. */
export async function buildOverdueSlips(db: NoolagamDB, now = Date.now()): Promise<PrintableOverdueSlip[]> {
  const overdueLoans: Loan[] = await db.loans.where('status').equals('active').and((l) => l.dueDate < now).toArray();
  const byMember = new Map<string, PrintableOverdueSlip>();
  for (const loan of overdueLoans) {
    if (!loan.memberId) continue;
    const member = await db.members.get(loan.memberId);
    if (!member) continue;
    const item = await db.items.get(loan.itemId);
    const biblio = item ? await db.biblios.get(item.biblioId) : undefined;
    if (!byMember.has(member.id)) byMember.set(member.id, { memberName: member.name, classGroup: member.classGroup, items: [] });
    byMember.get(member.id)!.items.push({ title: biblio?.titleEn ?? biblio?.titleTa ?? '(unknown)', dueDate: loan.dueDate });
  }
  return Array.from(byMember.values());
}
