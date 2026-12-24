import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFreshVault } from '../domain/seed';
import { mergeVaultState } from '../sync/crdt';
import { BudgetProvider, useBudgetStore } from '../store/useBudgetStore';
import { AppShell } from '../components/AppShell';
import { TransactionsView } from './TransactionsView';
import { TransactionModal } from '../components/TransactionModal';
import { useState } from 'react';
import type { Transaction } from '../domain/types';

vi.mock('../sync/p2p', () => ({
  P2PSyncClient: class MockP2P {
    connect = vi.fn(async () => {});
    disconnect = vi.fn();
    broadcastVaultDelta = vi.fn(async () => {});
    requestSync = vi.fn(async () => {});
  },
}));

describe('Code Review Regression Tests', () => {
  it('Critical #1: newly opened Phone B seed does not clobber Phone A edits or deletions', () => {
    const phoneA = createFreshVault('phone-a', 1000);
    // Phone A edits Checking opening balance, renames Groceries, deletes Fun & Misc, changes currency
    phoneA.accounts['acc-hh-checking'] = {
      ...phoneA.accounts['acc-hh-checking'],
      openingBalanceCents: 500000,
      updatedAt: 5000,
      deviceId: 'phone-a',
    };
    phoneA.envelopes['env-hh-fun'] = {
      ...phoneA.envelopes['env-hh-fun'],
      deleted: true,
      updatedAt: 5001,
      deviceId: 'phone-a',
    };
    phoneA.settings = { ...phoneA.settings, currency: 'CAD', updatedAt: 5002, deviceId: 'phone-a' };

    // Phone B opens for the first time LATER (at t=10000)
    const phoneB = createFreshVault('phone-b', 10000);

    const mergedOnB = mergeVaultState(phoneB, phoneA);
    const mergedOnA = mergeVaultState(phoneA, phoneB);

    expect(mergedOnB.accounts['acc-hh-checking'].openingBalanceCents).toBe(500000);
    expect(mergedOnA.accounts['acc-hh-checking'].openingBalanceCents).toBe(500000);
    expect(mergedOnB.envelopes['env-hh-fun'].deleted).toBe(true);
    expect(mergedOnB.settings.currency).toBe('CAD');
  });

  it('Critical #2: editing an existing fill transaction in TransactionModal succeeds without error', async () => {
    const user = userEvent.setup();
    const fillTx: Transaction = {
      id: 'tx-fill-edit',
      updatedAt: 2000,
      deviceId: 'dev-1',
      deleted: false,
      book: 'household',
      kind: 'fill',
      date: '2026-12-20',
      payee: 'Envelope Fill',
      amountCents: 50000,
      splits: [{ envelopeId: 'env-hh-groceries', amountCents: 50000 }],
      notes: 'Initial note',
      cleared: true,
    };

    const onClose = vi.fn();
    render(
      <BudgetProvider>
        <TransactionModal initial={fillTx} onClose={onClose} />
      </BudgetProvider>
    );

    await waitFor(() => expect(screen.getByLabelText(/notes/i)).toBeInTheDocument());
    // Fill has no account field
    expect(screen.queryByLabelText(/^account$/i)).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText(/notes/i));
    await user.type(screen.getByLabelText(/notes/i), 'Updated fill note');
    await user.click(screen.getByRole('button', { name: /save transaction/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('Important #1: standalone debt_payment does not credit an unrelated account', async () => {
    const user = userEvent.setup();
    let savedTx: Transaction | undefined;

    function DebtHarness() {
      const store = useBudgetStore();
      const [open, setOpen] = useState(false);

      if (!store.ready || !store.vault) return <div>loading</div>;
      savedTx = Object.values(store.vault.transactions).find((t) => t.kind === 'debt_payment');

      return (
        <div>
          <button
            onClick={async () => {
              await store.saveEnvelope({
                book: 'household',
                name: 'Student Loan',
                kind: 'debt',
                budgetCents: 20000,
                period: 'monthly',
                startingDebtCents: 100000,
                sortOrder: 99,
              });
              setOpen(true);
            }}
          >
            setup-debt
          </button>
          {open && <TransactionModal onClose={() => setOpen(false)} />}
        </div>
      );
    }

    render(
      <BudgetProvider>
        <DebtHarness />
      </BudgetProvider>
    );

    await waitFor(() => expect(screen.getByText('setup-debt')).toBeInTheDocument());
    await user.click(screen.getByText('setup-debt'));
    await waitFor(() => expect(screen.getByRole('button', { name: /debt pay/i })).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /debt pay/i }));
    await user.type(screen.getByLabelText(/amount/i), '100.00');
    await user.type(screen.getByLabelText(/payee/i), 'Loan Payment');
    await user.click(screen.getByRole('button', { name: /save transaction/i }));

    await waitFor(() => expect(savedTx).toBeDefined());
    expect(savedTx?.toAccountId).toBeUndefined();
  });

  it('Important #3: switching books resets stale TransactionsView filters', async () => {
    const user = userEvent.setup();

    function FilterHarness() {
      const store = useBudgetStore();
      if (!store.ready) return <div>loading</div>;
      return (
        <AppShell activeTab="transactions" onSelectTab={() => {}} onQuickAdd={() => {}}>
          <button
            onClick={() =>
              void store.saveTransaction({
                book: 'dental',
                kind: 'expense',
                date: '2026-12-24',
                payee: 'Dental Cleaning',
                amountCents: 9000,
                accountId: 'acc-dn-checking',
                splits: [{ envelopeId: 'env-dn-checkups', amountCents: 9000 }],
                notes: '',
                cleared: false,
              })
            }
          >
            seed-dental-tx
          </button>
          <TransactionsView onEditTransaction={() => {}} />
        </AppShell>
      );
    }

    render(
      <BudgetProvider>
        <FilterHarness />
      </BudgetProvider>
    );

    await waitFor(() => expect(screen.getByText('seed-dental-tx')).toBeInTheDocument());
    await user.click(screen.getByText('seed-dental-tx'));

    // Select Household Groceries filter
    await user.selectOptions(screen.getByLabelText(/filter by envelope/i), 'env-hh-groceries');
    // Switch to Dental tab
    await user.click(screen.getByRole('button', { name: /^dental$/i }));

    // Dental transaction must be visible (filter reset to 'all')
    await waitFor(() => expect(screen.getByText('Dental Cleaning')).toBeInTheDocument());
  });
});
