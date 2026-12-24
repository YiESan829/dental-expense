import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { BudgetProvider, useBudgetStore } from '../store/useBudgetStore';
import { AppShell, type MainTab } from '../components/AppShell';
import { EnvelopesView } from './EnvelopesView';
import { TransactionsView } from './TransactionsView';
import { AccountsView } from './AccountsView';
import { FillEnvelopesModal } from '../components/FillEnvelopesModal';
import { TransactionModal } from '../components/TransactionModal';

vi.mock('../sync/p2p', () => ({
  P2PSyncClient: class MockP2P {
    connect = vi.fn(async () => {});
    disconnect = vi.fn();
    broadcastVaultDelta = vi.fn(async () => {});
    requestSync = vi.fn(async () => {});
  },
}));

function CoreAppHarness() {
  const { ready } = useBudgetStore();
  const [tab, setTab] = useState<MainTab>('envelopes');
  const [fillOpen, setFillOpen] = useState(false);
  const [txOpen, setTxOpen] = useState(false);

  if (!ready) return <div>Loading...</div>;

  return (
    <AppShell
      activeTab={tab}
      onSelectTab={setTab}
      onQuickAdd={() => setTxOpen(true)}
    >
      {tab === 'envelopes' && <EnvelopesView onOpenFill={() => setFillOpen(true)} />}
      {tab === 'transactions' && <TransactionsView onEditTransaction={() => setTxOpen(true)} />}
      {tab === 'accounts' && <AccountsView />}
      {fillOpen && <FillEnvelopesModal onClose={() => setFillOpen(false)} />}
      {txOpen && <TransactionModal onClose={() => setTxOpen(false)} />}
    </AppShell>
  );
}

describe('Core Mobile UI flows', () => {
  it('switches cleanly between Household and Dental tabs and logs a Dental expense', async () => {
    const user = userEvent.setup();
    render(
      <BudgetProvider>
        <CoreAppHarness />
      </BudgetProvider>
    );

    await waitFor(() => expect(screen.getByText('Groceries')).toBeInTheDocument());
    expect(screen.queryByText('Checkups & Cleanings')).not.toBeInTheDocument();

    // Switch to Dental tab
    await user.click(screen.getByRole('button', { name: /dental/i }));
    expect(screen.getByText('Checkups & Cleanings')).toBeInTheDocument();
    expect(screen.queryByText('Groceries')).not.toBeInTheDocument();

    // Open quick add (+) and log a Dental expense
    await user.click(screen.getByRole('button', { name: /add transaction/i }));
    await user.type(screen.getByLabelText(/amount/i), '85.50');
    await user.type(screen.getByLabelText(/payee/i), 'Bright Dental');
    await user.click(screen.getByRole('button', { name: /save transaction/i }));

    // Navigate to Transactions tab and verify it appears in Dental
    await user.click(screen.getByRole('button', { name: /transactions/i }));
    await waitFor(() => expect(screen.getByText('Bright Dental')).toBeInTheDocument());

    // Switch back to Household tab: Dental transaction must NOT leak
    await user.click(screen.getByRole('button', { name: /household/i }));
    expect(screen.queryByText('Bright Dental')).not.toBeInTheDocument();
  });

  it('fills envelopes via Fill All to Budget and supports Reconcile on Accounts', async () => {
    const user = userEvent.setup();
    render(
      <BudgetProvider>
        <CoreAppHarness />
      </BudgetProvider>
    );

    await waitFor(() => expect(screen.getByText('Groceries')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /fill envelopes/i }));
    await user.click(screen.getByRole('button', { name: /fill all to budget/i }));
    await user.click(screen.getByRole('button', { name: /confirm fill/i }));

    await waitFor(() => expect(screen.getByText('$600.00')).toBeInTheDocument());

    // Open Accounts and start Reconcile
    await user.click(screen.getByRole('button', { name: /accounts/i }));
    await waitFor(() => expect(screen.getByText('Household Checking')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: /reconcile/i })[0]);
    expect(screen.getByLabelText(/statement balance/i)).toBeInTheDocument();
  });
});
