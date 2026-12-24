import { describe, it, expect } from 'vitest';
import { createFreshVault } from './seed';
import { importGoodbudgetCsv } from './goodbudgetImport';

const SAMPLE_GOODBUDGET_CSV = `Date,Envelope,Account,Name,Notes,Amount,Status
12/20/2026,Groceries,Household Checking,"Trader Joe's, Inc.",Weekly food,-85.50,Cleared
12/21/2026,Orthodontics,Chase Visa,Dr. Chen,Braces checkup,"-1,200.00",
12/22/2026,[Unallocated],Household Checking,Paycheck,Dec salary,3500.00,Cleared
12/23/2026,Groceries,,Fill from New Income,Monthly fill,500.00,Cleared
`;

describe('Goodbudget CSV importer', () => {
  it('parses Goodbudget CSV rows, creates missing envelopes/accounts, and imports into target book', () => {
    const vault = createFreshVault('dev-1');
    const result = importGoodbudgetCsv(SAMPLE_GOODBUDGET_CSV, vault, 'household', 'dev-1', 9000);

    expect(result.importedCount).toBe(4);
    expect(result.createdEnvelopes).toContain('Orthodontics');
    expect(result.createdAccounts).toContain('Chase Visa');

    const txs = Object.values(result.nextVault.transactions).filter((t) => !t.deleted);
    expect(txs).toHaveLength(4);

    const tj = txs.find((t) => t.payee === "Trader Joe's, Inc.");
    expect(tj?.kind).toBe('expense');
    expect(tj?.date).toBe('2026-12-20');
    expect(tj?.amountCents).toBe(8550);
    expect(tj?.cleared).toBe(true);
    expect(tj?.splits[0].envelopeId).toBe('env-hh-groceries');

    const ortho = txs.find((t) => t.payee === 'Dr. Chen');
    expect(ortho?.kind).toBe('expense');
    expect(ortho?.amountCents).toBe(120000);
    expect(ortho?.cleared).toBe(false);
    const chaseAcc = Object.values(result.nextVault.accounts).find((a) => a.name === 'Chase Visa');
    expect(chaseAcc?.type).toBe('credit');
    expect(ortho?.accountId).toBe(chaseAcc?.id);

    const paycheck = txs.find((t) => t.payee === 'Paycheck');
    expect(paycheck?.kind).toBe('income');
    expect(paycheck?.amountCents).toBe(350000);
    expect(paycheck?.splits[0].envelopeId).toBe('unallocated');

    const fill = txs.find((t) => t.payee === 'Fill from New Income');
    expect(fill?.kind).toBe('fill');
    expect(fill?.amountCents).toBe(50000);
    expect(fill?.splits[0].envelopeId).toBe('env-hh-groceries');
  });

  it('is idempotent when re-importing the same CSV file (no duplicates)', () => {
    const vault = createFreshVault('dev-1');
    const first = importGoodbudgetCsv(SAMPLE_GOODBUDGET_CSV, vault, 'dental', 'dev-1', 9000);
    const second = importGoodbudgetCsv(SAMPLE_GOODBUDGET_CSV, first.nextVault, 'dental', 'dev-1', 9500);

    expect(first.importedCount).toBe(4);
    expect(second.importedCount).toBe(0);
    expect(Object.values(second.nextVault.transactions).filter((t) => !t.deleted)).toHaveLength(4);
  });

  it('rejects empty or invalid CSV without required Date/Amount columns', () => {
    const vault = createFreshVault('dev-1');
    expect(() => importGoodbudgetCsv('Foo,Bar\n1,2', vault, 'household', 'dev-1', 9000)).toThrow(
      /Date.*Amount|column/i
    );
  });
});
