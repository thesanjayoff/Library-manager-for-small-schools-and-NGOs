import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type NoolagamDB } from '../db/schema';
import { newId } from './ids';
import { createMember } from './members';
import { checkout } from './lending';
import { buildReminderMessage, buildWhatsAppLink, dueSoonAndOverdue } from './reminders';

let db: NoolagamDB;
let counter = 0;

beforeEach(async () => {
  counter++;
  db = createTestDb(`test-reminders-${counter}-${newId()}`);
  await db.open();
});

afterEach(() => db.close());

describe('dueSoonAndOverdue', () => {
  it('groups items due soon or overdue by class', async () => {
    const member = await createMember(db, { name: 'Kavi', barcode: 'MR1', memberType: 'student', classGroup: 'Class 4', status: 'active', consentReadingHistory: false, joinedAt: Date.now() });
    await db.items.add({ id: 'ritem', biblioId: 'b1', barcode: 'RB1', acquisitionSource: 'purchase', status: 'available', itemType: 'standard', createdAt: Date.now(), updatedAt: Date.now() });
    const past = Date.now() - 20 * 24 * 60 * 60 * 1000; // checkout 20 days ago -> overdue under default 14-day period
    await checkout(db, { memberId: member.id, itemId: 'ritem' }, past);

    const groups = await dueSoonAndOverdue(db, 7);
    expect(groups).toHaveLength(1);
    expect(groups[0].classGroup).toBe('Class 4');
    expect(groups[0].items[0].memberName).toBe('Kavi');
    expect(groups[0].items[0].daysOverdue).toBeGreaterThan(0);
  });
});

describe('buildReminderMessage', () => {
  it('is polite and does not shame the borrower', () => {
    const msg = buildReminderMessage({ memberName: 'Kavi', title: 'A Book', dueDate: Date.now(), daysOverdue: 3, libraryName: 'Noolagam' }, 'en');
    expect(msg).toContain('Kavi');
    expect(msg).toContain('A Book');
    expect(msg.toLowerCase()).not.toContain('fine');
    expect(msg.toLowerCase()).not.toContain('punish');
  });

  it('produces a Tamil message when requested', () => {
    const msg = buildReminderMessage({ memberName: 'கவி', title: 'புத்தகம்', dueDate: Date.now(), daysOverdue: 0, libraryName: 'நூலகம்' }, 'ta');
    expect(msg).toMatch(/[஀-௿]/);
  });
});

describe('buildWhatsAppLink', () => {
  it('builds a wa.me link with the message url-encoded', () => {
    const link = buildWhatsAppLink('+91 98765 43210', 'Hello there');
    expect(link).toBe('https://wa.me/919876543210?text=Hello%20there');
  });
});
