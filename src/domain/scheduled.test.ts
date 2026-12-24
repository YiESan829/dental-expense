import { describe, it, expect } from 'vitest';
import type { ScheduledItem } from './types';
import { advanceDate, buildDeterministicTxId, materialiseDueScheduled } from './scheduled';
import { createFreshVault } from './seed';

describe('scheduled transactions & fresh vault seeding', () => {
  it('advances weekly, biweekly, monthly (clamping month-end), and yearly dates accurately', () => {
    expect(advanceDate('2026-12-01', 'weekly')).toBe('2026-12-08');
    expect(advanceDate('2026-12-01', 'biweekly')).toBe('2026-12-15');
    expect(advanceDate('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(advanceDate('2024-01-31', 'monthly')).toBe('2024-02-29'); // leap year
    expect(advanceDate('2026-12-24', 'yearly')).toBe('2027-12-24');
  });

  it('materialises overdue occurrences with identical deterministic IDs across two offline devices', () => {
    const item: ScheduledItem = {
      id: 'sched-rent',
      updatedAt: 1000,
      deviceId: 'dev-a',
      deleted: false,
      book: 'household',
      name: 'Monthly Rent',
      kind: 'expense',
      amountCents: 200000,
      payee: 'Landlord',
      accountId: 'acc-chk',
      splits: [{ envelopeId: 'env-house', amountCents: 200000 }],
      notes: 'Auto rent',
      frequency: 'monthly',
      nextDueDate: '2026-11-01',
      active: true,
    };

    const phoneA = materialiseDueScheduled([item], [], '2026-12-24', 'dev-a', 5000);
    const phoneB = materialiseDueScheduled([item], [], '2026-12-24', 'dev-b', 6000);

    expect(phoneA.newTransactions).toHaveLength(2); // Nov 1 and Dec 1
    expect(phoneB.newTransactions).toHaveLength(2);
    expect(phoneA.newTransactions[0].id).toBe(buildDeterministicTxId('sched-rent', '2026-11-01'));
    expect(phoneA.newTransactions[0].id).toBe(phoneB.newTransactions[0].id);
    expect(phoneA.newTransactions[1].id).toBe(phoneB.newTransactions[1].id);
    expect(phoneA.updatedItems[0].nextDueDate).toBe('2027-01-01');

    // Re-running with existing transactions produces zero duplicates
    const rerun = materialiseDueScheduled([item], phoneA.newTransactions, '2026-12-24', 'dev-a', 7000);
    expect(rerun.newTransactions).toHaveLength(0);
  });

  it('seeds a fresh vault with separate Household and Dental envelopes and starter accounts', () => {
    const vault = createFreshVault('dev-1', 1000);
    const envelopes = Object.values(vault.envelopes);
    const accounts = Object.values(vault.accounts);

    const householdEnvs = envelopes.filter((e) => e.book === 'household');
    const dentalEnvs = envelopes.filter((e) => e.book === 'dental');

    expect(householdEnvs.length).toBeGreaterThanOrEqual(6);
    expect(dentalEnvs.length).toBeGreaterThanOrEqual(4);
    expect(householdEnvs.some((e) => e.name === 'Groceries')).toBe(true);
    expect(dentalEnvs.some((e) => e.name === 'Checkups & Cleanings')).toBe(true);
    expect(accounts.some((a) => a.book === 'household')).toBe(true);
    expect(accounts.some((a) => a.book === 'dental')).toBe(true);
    expect(vault.settings.currency).toBe('USD');
  });
});
