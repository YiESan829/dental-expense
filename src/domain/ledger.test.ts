import { describe, it, expect } from 'vitest';
import type { Account, Envelope, Transaction } from './types';
import {
  validateTransaction,
  computeAccountBalances,
  computeEnvelopeBalances,
  computeUnallocatedCents,
} from './ledger';

const meta = (id: string, deleted = false) => ({
  id,
  updatedAt: 1000,
  deviceId: 'dev-1',
  deleted,
});

const baseAccounts: Account[] = [
  {
    ...meta('acc-chk'),
    book: 'household',
    name: 'Checking',
    type: 'checking',
    openingBalanceCents: 100000, // $1,000.00
  },
  {
    ...meta('acc-cc'),
    book: 'household',
    name: 'Visa',
    type: 'credit',
    openingBalanceCents: -50000, // -$500.00 starting credit debt
  },
  {
    ...meta('acc-dental'),
    book: 'dental',
    name: 'Dental Checking',
    type: 'checking',
    openingBalanceCents: 40000, // $400.00
  },
];

const baseEnvelopes: Envelope[] = [
  {
    ...meta('env-groc'),
    book: 'household',
    name: 'Groceries',
    kind: 'regular',
    budgetCents: 50000,
    period: 'monthly',
    sortOrder: 0,
  },
  {
    ...meta('env-dine'),
    book: 'household',
    name: 'Dining Out',
    kind: 'regular',
    budgetCents: 20000,
    period: 'monthly',
    sortOrder: 1,
  },
  {
    ...meta('env-debt'),
    book: 'household',
    name: 'Visa Payoff',
    kind: 'debt',
    budgetCents: 15000,
    period: 'monthly',
    startingDebtCents: 50000,
    linkedAccountId: 'acc-cc',
    sortOrder: 2,
  },
  {
    ...meta('env-dental-care'),
    book: 'dental',
    name: 'Checkups',
    kind: 'regular',
    budgetCents: 30000,
    period: 'monthly',
    sortOrder: 0,
  },
];

describe('ledger derivation engine', () => {
  it('funds Unallocated from asset account opening balances only (excludes credit and other books)', () => {
    expect(computeUnallocatedCents(baseAccounts, [], 'household')).toBe(100000);
    expect(computeUnallocatedCents(baseAccounts, [], 'dental')).toBe(40000);
  });

  it('handles fill, split expense, deleted tombstones, and envelope/account transfers accurately', () => {
    const txs: Transaction[] = [
      // Fill $500 to Groceries, $200 to Dining
      {
        ...meta('tx-fill'),
        book: 'household',
        kind: 'fill',
        date: '2026-12-01',
        payee: 'Monthly Fill',
        amountCents: 70000,
        splits: [
          { envelopeId: 'env-groc', amountCents: 50000 },
          { envelopeId: 'env-dine', amountCents: 20000 },
        ],
        notes: '',
        cleared: true,
      },
      // Split expense of $120 ($80 Groceries + $40 Dining) on Checking
      {
        ...meta('tx-exp'),
        book: 'household',
        kind: 'expense',
        date: '2026-12-10',
        payee: 'Costco',
        amountCents: 12000,
        accountId: 'acc-chk',
        splits: [
          { envelopeId: 'env-groc', amountCents: 8000 },
          { envelopeId: 'env-dine', amountCents: 4000 },
        ],
        notes: 'Split groceries + food court',
        cleared: false,
      },
      // Soft-deleted expense must be ignored
      {
        ...meta('tx-del', true),
        book: 'household',
        kind: 'expense',
        date: '2026-12-11',
        payee: 'Deleted Store',
        amountCents: 99999,
        accountId: 'acc-chk',
        splits: [{ envelopeId: 'env-groc', amountCents: 99999 }],
        notes: '',
        cleared: true,
      },
      // Envelope transfer: $50 from Dining to Groceries
      {
        ...meta('tx-env-xfer'),
        book: 'household',
        kind: 'envelope_transfer',
        date: '2026-12-12',
        payee: 'Rebalance',
        amountCents: 5000,
        fromEnvelopeId: 'env-dine',
        toEnvelopeId: 'env-groc',
        splits: [],
        notes: '',
        cleared: true,
      },
      // Account transfer: $100 Checking -> Visa (no envelope impact)
      {
        ...meta('tx-acc-xfer'),
        book: 'household',
        kind: 'account_transfer',
        date: '2026-12-13',
        payee: 'Card Payment',
        amountCents: 10000,
        accountId: 'acc-chk',
        toAccountId: 'acc-cc',
        splits: [],
        notes: '',
        cleared: true,
      },
      // Dental expense must NOT affect household
      {
        ...meta('tx-dental'),
        book: 'dental',
        kind: 'expense',
        date: '2026-12-14',
        payee: 'Dr. Smile',
        amountCents: 15000,
        accountId: 'acc-dental',
        splits: [{ envelopeId: 'env-dental-care', amountCents: 15000 }],
        notes: '',
        cleared: true,
      },
    ];

    expect(computeUnallocatedCents(baseAccounts, txs, 'household')).toBe(30000); // 1000 - 700
    expect(computeUnallocatedCents(baseAccounts, txs, 'dental')).toBe(40000);

    const envBalances = computeEnvelopeBalances(baseEnvelopes, txs, 'household', '2026-12');
    expect(envBalances['env-groc'].availableCents).toBe(47000); // 500 - 80 + 50
    expect(envBalances['env-groc'].spentThisMonthCents).toBe(8000);
    expect(envBalances['env-dine'].availableCents).toBe(11000); // 200 - 40 - 50
    expect(envBalances['env-dine'].spentThisMonthCents).toBe(4000);

    const accBalances = computeAccountBalances(baseAccounts, txs, 'household');
    expect(accBalances['acc-chk'].currentCents).toBe(78000); // 1000 - 120 - 100
    expect(accBalances['acc-chk'].clearedCents).toBe(90000); // 1000 - 100 (tx-exp uncleared)
    expect(accBalances['acc-cc'].currentCents).toBe(-40000); // -500 + 100
  });

  it('tracks debt_payment across envelope cash, remainingDebtCents, paying account, and linked credit account', () => {
    const txs: Transaction[] = [
      {
        ...meta('tx-fill-debt'),
        book: 'household',
        kind: 'fill',
        date: '2026-12-01',
        payee: 'Fill Debt',
        amountCents: 15000,
        splits: [{ envelopeId: 'env-debt', amountCents: 15000 }],
        notes: '',
        cleared: true,
      },
      {
        ...meta('tx-pay-debt'),
        book: 'household',
        kind: 'debt_payment',
        date: '2026-12-15',
        payee: 'Visa Payoff Payment',
        amountCents: 12000,
        accountId: 'acc-chk',
        toAccountId: 'acc-cc',
        splits: [{ envelopeId: 'env-debt', amountCents: 12000 }],
        notes: '',
        cleared: true,
      },
    ];

    const envBalances = computeEnvelopeBalances(baseEnvelopes, txs, 'household', '2026-12');
    expect(envBalances['env-debt'].availableCents).toBe(3000); // 150 - 120
    expect(envBalances['env-debt'].remainingDebtCents).toBe(38000); // 500 - 120

    const accBalances = computeAccountBalances(baseAccounts, txs, 'household');
    expect(accBalances['acc-chk'].currentCents).toBe(88000); // 1000 - 120
    expect(accBalances['acc-cc'].currentCents).toBe(-38000); // -500 + 120
  });

  it('validates transaction amounts, split sums, and transfer targets', () => {
    expect(
      validateTransaction({
        book: 'household',
        kind: 'expense',
        date: '2026-12-20',
        payee: 'Store',
        amountCents: 0,
        accountId: 'acc-chk',
        splits: [{ envelopeId: 'env-groc', amountCents: 0 }],
        notes: '',
        cleared: false,
      })
    ).toMatch(/greater than/i);

    expect(
      validateTransaction({
        book: 'household',
        kind: 'expense',
        date: '2026-12-20',
        payee: 'Split Mismatch',
        amountCents: 10000,
        accountId: 'acc-chk',
        splits: [
          { envelopeId: 'env-groc', amountCents: 6000 },
          { envelopeId: 'env-dine', amountCents: 3000 },
        ],
        notes: '',
        cleared: false,
      })
    ).toMatch(/split/i);

    expect(
      validateTransaction({
        book: 'household',
        kind: 'expense',
        date: '2026-12-20',
        payee: 'Valid Split',
        amountCents: 10000,
        accountId: 'acc-chk',
        splits: [
          { envelopeId: 'env-groc', amountCents: 6000 },
          { envelopeId: 'env-dine', amountCents: 4000 },
        ],
        notes: '',
        cleared: false,
      })
    ).toBeNull();
  });
});
