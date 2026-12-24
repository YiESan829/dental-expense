import type { RecurrenceFrequency, ScheduledItem, Transaction } from './types';

function parseIsoDate(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map((part) => Number.parseInt(part, 10));
  return { year: y, month: m, day: d };
}

function formatIsoDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function advanceDate(isoDate: string, frequency: RecurrenceFrequency): string {
  const { year, month, day } = parseIsoDate(isoDate);

  if (frequency === 'weekly' || frequency === 'biweekly') {
    const dt = new Date(Date.UTC(year, month - 1, day));
    dt.setUTCDate(dt.getUTCDate() + (frequency === 'weekly' ? 7 : 14));
    return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  if (frequency === 'monthly') {
    const nextMonthZero = month; // 0-indexed next month
    const targetYear = year + Math.floor(nextMonthZero / 12);
    const targetMonth = (nextMonthZero % 12) + 1;
    const clampedDay = Math.min(day, daysInMonth(targetYear, targetMonth));
    return formatIsoDate(targetYear, targetMonth, clampedDay);
  }

  // yearly
  const targetYear = year + 1;
  const clampedDay = Math.min(day, daysInMonth(targetYear, month));
  return formatIsoDate(targetYear, month, clampedDay);
}

export function buildDeterministicTxId(scheduledId: string, dueDate: string): string {
  return `sched:${scheduledId}:${dueDate}`;
}

export function materialiseDueScheduled(
  items: ScheduledItem[],
  existingTransactions: Transaction[],
  todayIso: string,
  deviceId: string,
  now: number
): { newTransactions: Transaction[]; updatedItems: ScheduledItem[] } {
  const existingIds = new Set(existingTransactions.map((t) => t.id));
  const newTransactions: Transaction[] = [];
  const updatedItems: ScheduledItem[] = [];

  for (const item of items) {
    if (item.deleted || !item.active) continue;
    if (item.nextDueDate > todayIso) continue;

    let cursor = item.nextDueDate;
    let safetyCounter = 0;

    while (cursor <= todayIso && safetyCounter < 36) {
      safetyCounter += 1;
      const txId = buildDeterministicTxId(item.id, cursor);
      if (!existingIds.has(txId)) {
        existingIds.add(txId);
        newTransactions.push({
          id: txId,
          updatedAt: now,
          deviceId,
          deleted: false,
          book: item.book,
          kind: item.kind,
          date: cursor,
          payee: item.payee || item.name,
          amountCents: item.amountCents,
          accountId: item.accountId,
          toAccountId: item.toAccountId,
          splits: item.splits.map((s) => ({ ...s })),
          notes: item.notes,
          cleared: false,
          scheduledSourceKey: `${item.id}:${cursor}`,
        });
      }
      cursor = advanceDate(cursor, item.frequency);
    }

    if (cursor !== item.nextDueDate) {
      updatedItems.push({
        ...item,
        nextDueDate: cursor,
        updatedAt: now,
        deviceId,
      });
    }
  }

  return { newTransactions, updatedItems };
}
