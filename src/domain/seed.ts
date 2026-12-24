import type { Account, Envelope, VaultState } from './types';

export function createFreshVault(deviceId: string, _now = 0): VaultState {
  // Stamp seeded starter records at epoch 0 so any real edit or tombstone on a paired phone
  // (updatedAt > 0) always wins over a freshly-opened second device's untouched defaults.
  const meta = (id: string) => ({
    id,
    updatedAt: 0,
    deviceId,
    deleted: false,
  });

  const starterEnvelopes: Envelope[] = [
    // Household starter envelopes
    { ...meta('env-hh-groceries'), book: 'household', name: 'Groceries', kind: 'regular', budgetCents: 60000, period: 'monthly', sortOrder: 0 },
    { ...meta('env-hh-dining'), book: 'household', name: 'Dining Out', kind: 'regular', budgetCents: 20000, period: 'monthly', sortOrder: 1 },
    { ...meta('env-hh-housing'), book: 'household', name: 'Housing', kind: 'regular', budgetCents: 180000, period: 'monthly', sortOrder: 2 },
    { ...meta('env-hh-utilities'), book: 'household', name: 'Utilities', kind: 'regular', budgetCents: 25000, period: 'monthly', sortOrder: 3 },
    { ...meta('env-hh-transport'), book: 'household', name: 'Transportation', kind: 'regular', budgetCents: 25000, period: 'monthly', sortOrder: 4 },
    { ...meta('env-hh-fun'), book: 'household', name: 'Fun & Misc', kind: 'regular', budgetCents: 15000, period: 'monthly', sortOrder: 5 },
    { ...meta('env-hh-emergency'), book: 'household', name: 'Emergency Fund', kind: 'goal', budgetCents: 30000, goalTargetCents: 500000, period: 'monthly', sortOrder: 6 },

    // Dental starter envelopes
    { ...meta('env-dn-checkups'), book: 'dental', name: 'Checkups & Cleanings', kind: 'regular', budgetCents: 15000, period: 'monthly', sortOrder: 0 },
    { ...meta('env-dn-treatments'), book: 'dental', name: 'Treatments & Procedures', kind: 'regular', budgetCents: 30000, period: 'monthly', sortOrder: 1 },
    { ...meta('env-dn-supplies'), book: 'dental', name: 'Supplies & Care', kind: 'regular', budgetCents: 5000, period: 'monthly', sortOrder: 2 },
    { ...meta('env-dn-insurance'), book: 'dental', name: 'Insurance & Copays', kind: 'regular', budgetCents: 10000, period: 'monthly', sortOrder: 3 },
    { ...meta('env-dn-reserve'), book: 'dental', name: 'Dental Reserve', kind: 'goal', budgetCents: 10000, goalTargetCents: 200000, period: 'monthly', sortOrder: 4 },
  ];

  const starterAccounts: Account[] = [
    { ...meta('acc-hh-checking'), book: 'household', name: 'Household Checking', type: 'checking', openingBalanceCents: 0 },
    { ...meta('acc-hh-card'), book: 'household', name: 'Household Credit Card', type: 'credit', openingBalanceCents: 0 },
    { ...meta('acc-dn-checking'), book: 'dental', name: 'Dental / HSA Account', type: 'checking', openingBalanceCents: 0 },
    { ...meta('acc-dn-card'), book: 'dental', name: 'Dental Credit Card', type: 'credit', openingBalanceCents: 0 },
  ];

  const envelopes: Record<string, Envelope> = {};
  for (const e of starterEnvelopes) envelopes[e.id] = e;

  const accounts: Record<string, Account> = {};
  for (const a of starterAccounts) accounts[a.id] = a;

  return {
    envelopes,
    accounts,
    transactions: {},
    scheduledItems: {},
    settings: {
      ...meta('app-settings'),
      currency: 'USD',
    },
  };
}
