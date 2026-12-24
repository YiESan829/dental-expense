import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFreshVault } from '../domain/seed';
import { buildTransactionsCsv } from '../domain/csv';
import { BudgetProvider } from '../store/useBudgetStore';
import { ReportsView } from './ReportsView';
import { SyncMoreView } from './SyncMoreView';

vi.mock('../sync/p2p', () => ({
  P2PSyncClient: class MockP2P {
    connect = vi.fn(async () => {});
    disconnect = vi.fn();
    broadcastVaultDelta = vi.fn(async () => {});
    requestSync = vi.fn(async () => {});
  },
}));

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn(async () => 'data:image/png;base64,MOCKQR'),
  },
}));

describe('CSV Export, ReportsView, and SyncMoreView', () => {
  it('exports only the active book non-deleted transactions with proper CSV escaping', () => {
    const vault = createFreshVault('dev-1', 1000);
    vault.transactions['tx-hh'] = {
      id: 'tx-hh',
      updatedAt: 2000,
      deviceId: 'dev-1',
      deleted: false,
      book: 'household',
      kind: 'expense',
      date: '2026-12-20',
      payee: 'Trader Joe, Inc.',
      amountCents: 4599,
      accountId: 'acc-hh-checking',
      splits: [{ envelopeId: 'env-hh-groceries', amountCents: 4599 }],
      notes: 'Weekly "produce"',
      cleared: true,
    };
    vault.transactions['tx-dn'] = {
      id: 'tx-dn',
      updatedAt: 2001,
      deviceId: 'dev-1',
      deleted: false,
      book: 'dental',
      kind: 'expense',
      date: '2026-12-21',
      payee: 'Smile Studio',
      amountCents: 12000,
      accountId: 'acc-dn-checking',
      splits: [{ envelopeId: 'env-dn-checkups', amountCents: 12000 }],
      notes: 'Cleaning',
      cleared: false,
    };

    const dentalCsv = buildTransactionsCsv(
      Object.values(vault.transactions),
      Object.values(vault.envelopes),
      Object.values(vault.accounts),
      'dental'
    );
    expect(dentalCsv).toContain('Smile Studio');
    expect(dentalCsv).toContain('120.00');
    expect(dentalCsv).not.toContain('Trader Joe');

    const hhCsv = buildTransactionsCsv(
      Object.values(vault.transactions),
      Object.values(vault.envelopes),
      Object.values(vault.accounts),
      'household'
    );
    expect(hhCsv).toContain('"Trader Joe, Inc."');
    expect(hhCsv).toContain('"Weekly ""produce"""');
    expect(hhCsv).not.toContain('Smile Studio');
  });

  it('renders ReportsView with Current Tab / Combined toggle and CSV export', async () => {
    const user = userEvent.setup();
    render(
      <BudgetProvider>
        <ReportsView />
      </BudgetProvider>
    );

    await waitFor(() => expect(screen.getByText(/spending by envelope/i)).toBeInTheDocument());
    expect(screen.getByText(/income vs\. spending/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /export csv/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /combined/i }));
    expect(screen.getByRole('button', { name: /combined/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('creates a household pairing room with pairing code and renders Scheduled & Backup controls in SyncMoreView', async () => {
    const user = userEvent.setup();
    render(
      <BudgetProvider>
        <SyncMoreView />
      </BudgetProvider>
    );

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /create household pairing/i })).toBeInTheDocument()
    );

    await user.click(screen.getByRole('button', { name: /create household pairing/i }));
    await waitFor(() => expect(screen.getByText(/BUDGET1:/)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /share encrypted sync file/i })).toBeInTheDocument();
    expect(screen.getByText(/scheduled transactions/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /export json backup/i })).toBeInTheDocument();
  });
});
