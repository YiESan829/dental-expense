import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { BudgetProvider, useBudgetStore } from './useBudgetStore';
import { exportEncryptedSnapshot } from '../sync/snapshot';
import { createFreshVault } from '../domain/seed';

// Avoid real WebRTC network calls in unit tests
vi.mock('../sync/p2p', () => {
  return {
    P2PSyncClient: class MockP2P {
      connect = vi.fn(async () => {});
      disconnect = vi.fn();
      broadcastVaultDelta = vi.fn(async () => {});
      requestSync = vi.fn(async () => {});
    },
  };
});

function TestHarness() {
  const store = useBudgetStore();
  if (!store.ready || !store.vault) return <div>loading</div>;
  const activeEnvs = Object.values(store.vault.envelopes).filter(
    (e) => !e.deleted && e.book === store.activeBook
  );
  const activeTxs = Object.values(store.vault.transactions).filter(
    (t) => !t.deleted && t.book === store.activeBook
  );
  return (
    <div>
      <div data-testid="book">{store.activeBook}</div>
      <div data-testid="env-count">{activeEnvs.length}</div>
      <div data-testid="tx-count">{activeTxs.length}</div>
      <div data-testid="room">{store.syncCredentials?.roomId ?? 'none'}</div>
      <button onClick={() => store.setActiveBook('dental')}>to-dental</button>
      <button
        onClick={() =>
          store.saveTransaction({
            book: store.activeBook,
            kind: 'expense',
            date: '2026-12-24',
            payee: 'Clinic',
            amountCents: 7500,
            accountId: 'acc-dn-checking',
            splits: [{ envelopeId: 'env-dn-checkups', amountCents: 7500 }],
            notes: '',
            cleared: false,
          })
        }
      >
        add-tx
      </button>
      <button onClick={() => store.createHouseholdRoom()}>pair</button>
      <button
        onClick={async () => {
          const backup = store.exportJsonBackup();
          await store.restoreJsonBackup(backup);
        }}
      >
        restore-backup
      </button>
    </div>
  );
}

describe('BudgetProvider & useBudgetStore', () => {
  it('seeds vault, switches books, records transactions, pairs room, and unpairs on JSON restore', async () => {
    render(
      <BudgetProvider>
        <TestHarness />
      </BudgetProvider>
    );

    await waitFor(() => expect(screen.getByTestId('book')).toHaveTextContent('household'));
    expect(Number(screen.getByTestId('env-count').textContent)).toBeGreaterThanOrEqual(6);

    await act(async () => {
      screen.getByText('to-dental').click();
    });
    expect(screen.getByTestId('book')).toHaveTextContent('dental');
    expect(Number(screen.getByTestId('env-count').textContent)).toBeGreaterThanOrEqual(4);

    await act(async () => {
      screen.getByText('add-tx').click();
    });
    await waitFor(() => expect(screen.getByTestId('tx-count')).toHaveTextContent('1'));

    await act(async () => {
      screen.getByText('pair').click();
    });
    await waitFor(() => expect(screen.getByTestId('room')).not.toHaveTextContent('none'));

    await act(async () => {
      screen.getByText('restore-backup').click();
    });
    await waitFor(() => expect(screen.getByTestId('room')).toHaveTextContent('none'));
  });

  it('merges an incoming encrypted sync snapshot cleanly into the vault', async () => {
    let storeRef: ReturnType<typeof useBudgetStore> | null = null;
    function Capture() {
      storeRef = useBudgetStore();
      return <div>{storeRef.ready ? 'ready' : 'loading'}</div>;
    }

    render(
      <BudgetProvider>
        <Capture />
      </BudgetProvider>
    );

    await waitFor(() => expect(screen.getByText('ready')).toBeInTheDocument());

    const remoteVault = createFreshVault('remote-phone', Date.now() + 10_000);
    remoteVault.transactions['remote-tx-1'] = {
      id: 'remote-tx-1',
      updatedAt: Date.now() + 20_000,
      deviceId: 'remote-phone',
      deleted: false,
      book: 'dental',
      kind: 'expense',
      date: '2026-12-24',
      payee: 'Orthodontist',
      amountCents: 25000,
      accountId: 'acc-dn-checking',
      splits: [{ envelopeId: 'env-dn-treatments', amountCents: 25000 }],
      notes: 'Synced from Phone B',
      cleared: false,
    };

    const creds = { roomId: 'TEST-ROOM', passphrase: 'sync-password-123' };
    const encrypted = await exportEncryptedSnapshot(remoteVault, creds);

    await act(async () => {
      await storeRef!.importSyncSnapshot(encrypted, creds.passphrase);
    });

    expect(storeRef!.vault?.transactions['remote-tx-1']?.payee).toBe('Orthodontist');
  });
});
