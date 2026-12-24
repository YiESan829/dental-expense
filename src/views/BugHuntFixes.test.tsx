import { describe, it, expect } from 'vitest';
import { createFreshVault } from '../domain/seed';
import { importGoodbudgetCsv } from '../domain/goodbudgetImport';
import { buildManifest, computeDelta } from '../sync/crdt';
import { parsePlainBackup } from '../sync/snapshot';
import { buildTransactionsCsv } from '../domain/csv';
import { computeEnvelopeBalances } from '../domain/ledger';
import type { Transaction } from '../domain/types';

describe('Bug Hunt Regression Tests', () => {
  it('Goodbudget CSV: handles splits, Envelope Transfers, Account Transfers, DD/MM/YYYY, slug collisions, and row-shift re-import', () => {
    const csvV1 = `Date,Envelope,Account,Name,Notes,Details,Amount,Status
25/12/2026,[Split],Household Checking,Target,Split trip,Groceries:-40.00||Dining Out:-15.00,-55.00,Cleared
24/12/2026,Groceries,,Envelope Transfer,Rebalance,,-20.00,Cleared
24/12/2026,Dining Out,,Envelope Transfer,Rebalance,,20.00,Cleared
23/12/2026,,Household Checking,Account Transfer,Pay card,,-100.00,Cleared
23/12/2026,,Household Credit Card,Account Transfer,Pay card,,100.00,Cleared
22/12/2026,Dental Procedures & Orthodontics - Kids,Household Checking,Clinic A,,, -50.00,Cleared
22/12/2026,Dental Procedures & Orthodontics - Adults,Household Checking,Clinic B,,, -60.00,Cleared
`;

    const vault = createFreshVault('dev-1');
    const r1 = importGoodbudgetCsv(csvV1, vault, 'household', 'dev-1', 1000);
    const txs = Object.values(r1.nextVault.transactions).filter((t) => !t.deleted);

    // 1 split + 1 envelope_transfer + 1 account_transfer + 2 distinct clinic expenses = 5 txs
    expect(txs).toHaveLength(5);

    const splitTx = txs.find((t) => t.payee === 'Target');
    expect(splitTx?.date).toBe('2026-12-25');
    expect(splitTx?.splits).toHaveLength(2);
    expect(splitTx?.splits.reduce((s, l) => s + l.amountCents, 0)).toBe(5500);

    const envXfer = txs.find((t) => t.kind === 'envelope_transfer');
    expect(envXfer).toBeDefined();
    expect(envXfer?.amountCents).toBe(2000);
    expect(envXfer?.accountId).toBeUndefined();

    const accXfer = txs.find((t) => t.kind === 'account_transfer');
    expect(accXfer).toBeDefined();
    expect(accXfer?.amountCents).toBe(10000);

    // Slug collision: both long-prefix envelopes must exist distinctly
    const envs = Object.values(r1.nextVault.envelopes).filter((e) => !e.deleted && e.book === 'household');
    expect(envs.some((e) => e.name === 'Dental Procedures & Orthodontics - Kids')).toBe(true);
    expect(envs.some((e) => e.name === 'Dental Procedures & Orthodontics - Adults')).toBe(true);

    // Prepending a NEW row shifts all row indices — re-import must ONLY import the 1 new row (no duplicates!)
    const csvV2 = `Date,Envelope,Account,Name,Notes,Details,Amount,Status
26/12/2026,Groceries,Household Checking,New Store,,,-12.00,Cleared
25/12/2026,[Split],Household Checking,Target,Split trip,Groceries:-40.00||Dining Out:-15.00,-55.00,Cleared
24/12/2026,Groceries,,Envelope Transfer,Rebalance,,-20.00,Cleared
24/12/2026,Dining Out,,Envelope Transfer,Rebalance,,20.00,Cleared
23/12/2026,,Household Checking,Account Transfer,Pay card,,-100.00,Cleared
23/12/2026,,Household Credit Card,Account Transfer,Pay card,,100.00,Cleared
22/12/2026,Dental Procedures & Orthodontics - Kids,Household Checking,Clinic A,,, -50.00,Cleared
22/12/2026,Dental Procedures & Orthodontics - Adults,Household Checking,Clinic B,,, -60.00,Cleared
`;
    const r2 = importGoodbudgetCsv(csvV2, r1.nextVault, 'household', 'dev-1', 2000);
    expect(r2.importedCount).toBe(1);
    expect(Object.values(r2.nextVault.transactions).filter((t) => !t.deleted)).toHaveLength(6);
  });

  it('CRDT computeDelta transmits equal-timestamp winner when deviceId or deleted differs', () => {
    const vaultA = createFreshVault('dev-a');
    const vaultB = structuredClone(vaultA);

    const txA: Transaction = {
      id: 'tx-tie',
      updatedAt: 5000,
      deviceId: 'dev-a',
      deleted: false,
      book: 'household',
      kind: 'expense',
      date: '2026-12-24',
      payee: 'Phone A',
      amountCents: 1000,
      accountId: 'acc-hh-checking',
      splits: [{ envelopeId: 'env-hh-groceries', amountCents: 1000 }],
      notes: '',
      cleared: false,
    };
    const txB: Transaction = { ...txA, deviceId: 'dev-b', payee: 'Phone B' };

    vaultA.transactions['tx-tie'] = txA;
    vaultB.transactions['tx-tie'] = txB;

    const manifestA = buildManifest(vaultA);
    const deltaForA = computeDelta(vaultB, manifestA);
    // dev-b > dev-a at identical updatedAt=5000, so B must send tx-tie to A
    expect(deltaForA.transactions.map((t) => t.id)).toContain('tx-tie');
  });

  it('parsePlainBackup rejects arrays and invalid currency codes', () => {
    const arrayPayload = JSON.stringify({
      envelopes: [],
      accounts: [],
      transactions: [],
      scheduledItems: [],
      settings: [],
    });
    expect(() => parsePlainBackup(arrayPayload)).toThrow(/invalid/i);

    const badCurrency = createFreshVault('dev-1');
    badCurrency.settings.currency = 'NOT_A_CURRENCY';
    expect(() => parsePlainBackup(JSON.stringify(badCurrency))).toThrow(/currency|invalid/i);
  });

  it('CSV export neutralizes formula injection and ledger excludes reconciliation adjustments from monthly spending', () => {
    const vault = createFreshVault('dev-1');
    const adjTx: Transaction = {
      id: 'tx-adj',
      updatedAt: 1000,
      deviceId: 'dev-1',
      deleted: false,
      book: 'household',
      kind: 'expense',
      date: '2026-12-24',
      payee: '=CMD("calc")',
      amountCents: 2500,
      accountId: 'acc-hh-checking',
      splits: [{ envelopeId: 'env-hh-groceries', amountCents: 2500 }],
      notes: '+SUM(A1:A2)',
      cleared: true,
      isReconciliationAdjustment: true,
    };

    const csv = buildTransactionsCsv(
      [adjTx],
      Object.values(vault.envelopes),
      Object.values(vault.accounts),
      'household'
    );
    expect(csv).toContain("'=CMD");
    expect(csv).toContain("'+SUM");

    const bal = computeEnvelopeBalances(Object.values(vault.envelopes), [adjTx], 'household', '2026-12');
    expect(bal['env-hh-groceries'].spentThisMonthCents).toBe(0);
  });
});
