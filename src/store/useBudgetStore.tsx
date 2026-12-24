import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  Account,
  Book,
  Envelope,
  ScheduledItem,
  SyncCredentials,
  SyncDelta,
  Transaction,
  TransactionSplit,
  VaultState,
} from '../domain/types';
import { todayIso } from '../domain/date';
import { importGoodbudgetCsv, type GoodbudgetImportResult } from '../domain/goodbudgetImport';
import { validateTransaction, type TransactionDraft } from '../domain/ledger';
import { materialiseDueScheduled } from '../domain/scheduled';
import { createFreshVault } from '../domain/seed';
import { applyDelta, buildManifest, computeDelta, mergeVaultState } from '../sync/crdt';
import { generateRoomCredentials } from '../sync/crypto';
import {
  exportEncryptedSnapshot,
  exportPlainBackup,
  importEncryptedSnapshot,
  parsePlainBackup,
} from '../sync/snapshot';
import { P2PSyncClient, type SyncStatus } from '../sync/p2p';
import {
  getOrCreateDeviceId,
  loadSyncCredentials,
  loadVault,
  saveSyncCredentials,
  saveVault,
} from '../storage/db';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export type EnvelopeInput = Omit<Envelope, 'id' | 'updatedAt' | 'deviceId' | 'deleted'> & {
  id?: string;
};

export type AccountInput = Omit<Account, 'id' | 'updatedAt' | 'deviceId' | 'deleted'> & {
  id?: string;
};

export type ScheduledInput = Omit<ScheduledItem, 'id' | 'updatedAt' | 'deviceId' | 'deleted'> & {
  id?: string;
};

export interface BudgetStoreValue {
  ready: boolean;
  vault: VaultState | null;
  activeBook: Book;
  setActiveBook: (book: Book) => void;
  syncStatus: SyncStatus;
  syncError: string | null;
  peerCount: number;
  lastSyncedAt: number | null;
  syncCredentials: SyncCredentials | null;
  saveEnvelope: (input: EnvelopeInput) => Promise<Envelope>;
  deleteEnvelope: (id: string) => Promise<void>;
  saveAccount: (input: AccountInput) => Promise<Account>;
  deleteAccount: (id: string) => Promise<void>;
  saveTransaction: (input: TransactionDraft & { id?: string }) => Promise<{ error?: string; tx?: Transaction }>;
  deleteTransaction: (id: string) => Promise<void>;
  toggleTransactionCleared: (id: string) => Promise<void>;
  fillEnvelopes: (params: {
    book: Book;
    date: string;
    splits: TransactionSplit[];
    notes?: string;
  }) => Promise<{ error?: string }>;
  saveScheduledItem: (input: ScheduledInput) => Promise<ScheduledItem>;
  deleteScheduledItem: (id: string) => Promise<void>;
  postDueScheduledNow: () => Promise<number>;
  updateCurrency: (currency: string) => Promise<void>;
  createHouseholdRoom: () => Promise<SyncCredentials>;
  joinHouseholdRoom: (creds: SyncCredentials) => Promise<void>;
  leaveHouseholdRoom: () => Promise<void>;
  triggerSyncNow: () => Promise<void>;
  exportSyncSnapshot: () => Promise<string>;
  importSyncSnapshot: (jsonText: string, passphrase?: string) => Promise<void>;
  exportJsonBackup: () => string;
  restoreJsonBackup: (jsonText: string) => Promise<void>;
  importGoodbudgetCsvFile: (
    csvText: string,
    book: Book
  ) => Promise<Omit<GoodbudgetImportResult, 'nextVault' | 'delta'>>;
}

const BudgetContext = createContext<BudgetStoreValue | null>(null);

export function BudgetProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [vault, setVault] = useState<VaultState | null>(null);
  const [activeBook, setActiveBook] = useState<Book>('household');
  const [syncCredentials, setSyncCredentials] = useState<SyncCredentials | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('unpaired');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [peerCount, setPeerCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const vaultRef = useRef<VaultState | null>(null);
  const deviceIdRef = useRef<string>('local-device');
  const clockRef = useRef<number>(Date.now());
  const p2pRef = useRef<P2PSyncClient | null>(null);

  const nextTimestamp = useCallback(() => {
    const now = Date.now();
    clockRef.current = now > clockRef.current ? now : clockRef.current + 1;
    return clockRef.current;
  }, []);

  const commitVault = useCallback(
    async (next: VaultState, delta?: SyncDelta) => {
      vaultRef.current = next;
      setVault(next);
      await saveVault(next);
      if (delta && p2pRef.current) {
        await p2pRef.current.broadcastVaultDelta(delta);
      }
    },
    []
  );

  // Initialize IndexedDB, seed fresh vault if needed, materialize due scheduled items, connect P2P
  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      const deviceId = await getOrCreateDeviceId();
      if (cancelled) return;
      deviceIdRef.current = deviceId;

      let loaded = await loadVault();
      if (!loaded) {
        loaded = createFreshVault(deviceId, nextTimestamp());
        await saveVault(loaded);
      }

      // Materialise due scheduled transactions deterministically
      const due = materialiseDueScheduled(
        Object.values(loaded.scheduledItems),
        Object.values(loaded.transactions),
        todayIso(),
        deviceId,
        nextTimestamp()
      );
      if (due.newTransactions.length > 0 || due.updatedItems.length > 0) {
        const nextTxs = { ...loaded.transactions };
        for (const tx of due.newTransactions) nextTxs[tx.id] = tx;
        const nextItems = { ...loaded.scheduledItems };
        for (const item of due.updatedItems) nextItems[item.id] = item;
        loaded = { ...loaded, transactions: nextTxs, scheduledItems: nextItems };
        await saveVault(loaded);
      }

      const creds = await loadSyncCredentials();
      if (cancelled) return;

      vaultRef.current = loaded;
      setVault(loaded);
      setSyncCredentials(creds);
      setReady(true);

      const client = new P2PSyncClient({
        getVault: () => vaultRef.current,
        onDeltaReceived: (delta) => {
          const current = vaultRef.current;
          if (!current) return;
          const merged = applyDelta(current, delta);
          vaultRef.current = merged;
          setVault(merged);
          setLastSyncedAt(Date.now());
          void saveVault(merged);
        },
        onPeersChange: (count) => {
          setPeerCount(count);
        },
        onStatusChange: (status, message) => {
          setSyncStatus(status);
          setSyncError(message ?? null);
        },
      });
      p2pRef.current = client;

      if (creds) {
        void client.connect(creds);
      } else {
        setSyncStatus('unpaired');
      }
    };

    void init();

    return () => {
      cancelled = true;
      p2pRef.current?.disconnect();
    };
  }, [nextTimestamp]);

  // Recover live P2P sync after offline->online transitions or mobile PWA backgrounding
  useEffect(() => {
    if (!syncCredentials) return;

    const handleOnlineOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (p2pRef.current?.isConnected()) {
        void p2pRef.current.requestSync();
      } else {
        void p2pRef.current?.connect(syncCredentials);
      }
    };

    const handleOffline = () => {
      p2pRef.current?.disconnect();
      setSyncStatus('offline');
    };

    window.addEventListener('online', handleOnlineOrVisible);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleOnlineOrVisible);
    return () => {
      window.removeEventListener('online', handleOnlineOrVisible);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleOnlineOrVisible);
    };
  }, [syncCredentials]);

  const saveEnvelope = useCallback(
    async (input: EnvelopeInput): Promise<Envelope> => {
      const current = vaultRef.current;
      if (!current) throw new Error('Vault not ready');
      const rec: Envelope = {
        ...input,
        id: input.id ?? makeId('env'),
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
        deleted: false,
      };
      const next: VaultState = {
        ...current,
        envelopes: { ...current.envelopes, [rec.id]: rec },
      };
      await commitVault(next, { envelopes: [rec], accounts: [], transactions: [], scheduledItems: [] });
      return rec;
    },
    [commitVault, nextTimestamp]
  );

  const deleteEnvelope = useCallback(
    async (id: string) => {
      const current = vaultRef.current;
      if (!current || !current.envelopes[id]) return;
      const isReferenced =
        Object.values(current.transactions).some(
          (t) =>
            !t.deleted &&
            (t.fromEnvelopeId === id ||
              t.toEnvelopeId === id ||
              t.splits.some((s) => s.envelopeId === id))
        ) ||
        Object.values(current.scheduledItems).some(
          (s) => !s.deleted && s.splits.some((sp) => sp.envelopeId === id)
        );

      const rec: Envelope = {
        ...current.envelopes[id],
        ...(isReferenced ? { archived: true } : { deleted: true }),
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
      };
      const next: VaultState = {
        ...current,
        envelopes: { ...current.envelopes, [id]: rec },
      };
      await commitVault(next, { envelopes: [rec], accounts: [], transactions: [], scheduledItems: [] });
    },
    [commitVault, nextTimestamp]
  );

  const saveAccount = useCallback(
    async (input: AccountInput): Promise<Account> => {
      const current = vaultRef.current;
      if (!current) throw new Error('Vault not ready');
      const rec: Account = {
        ...input,
        id: input.id ?? makeId('acc'),
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
        deleted: false,
      };
      const next: VaultState = {
        ...current,
        accounts: { ...current.accounts, [rec.id]: rec },
      };
      await commitVault(next, { envelopes: [], accounts: [rec], transactions: [], scheduledItems: [] });
      return rec;
    },
    [commitVault, nextTimestamp]
  );

  const deleteAccount = useCallback(
    async (id: string) => {
      const current = vaultRef.current;
      if (!current || !current.accounts[id]) return;
      const isReferenced =
        Object.values(current.transactions).some(
          (t) => !t.deleted && (t.accountId === id || t.toAccountId === id)
        ) ||
        Object.values(current.scheduledItems).some(
          (s) => !s.deleted && (s.accountId === id || s.toAccountId === id)
        );

      const rec: Account = {
        ...current.accounts[id],
        ...(isReferenced ? { archived: true } : { deleted: true }),
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
      };
      const next: VaultState = {
        ...current,
        accounts: { ...current.accounts, [id]: rec },
      };
      await commitVault(next, { envelopes: [], accounts: [rec], transactions: [], scheduledItems: [] });
    },
    [commitVault, nextTimestamp]
  );

  const saveTransaction = useCallback(
    async (input: TransactionDraft & { id?: string }): Promise<{ error?: string; tx?: Transaction }> => {
      const current = vaultRef.current;
      if (!current) return { error: 'Vault not ready' };
      const err = validateTransaction(input);
      if (err) return { error: err };

      const rec: Transaction = {
        ...input,
        id: input.id ?? makeId('tx'),
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
        deleted: false,
      };
      const next: VaultState = {
        ...current,
        transactions: { ...current.transactions, [rec.id]: rec },
      };
      await commitVault(next, { envelopes: [], accounts: [], transactions: [rec], scheduledItems: [] });
      return { tx: rec };
    },
    [commitVault, nextTimestamp]
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      const current = vaultRef.current;
      if (!current || !current.transactions[id]) return;
      const rec: Transaction = {
        ...current.transactions[id],
        deleted: true,
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
      };
      const next: VaultState = {
        ...current,
        transactions: { ...current.transactions, [id]: rec },
      };
      await commitVault(next, { envelopes: [], accounts: [], transactions: [rec], scheduledItems: [] });
    },
    [commitVault, nextTimestamp]
  );

  const toggleTransactionCleared = useCallback(
    async (id: string) => {
      const current = vaultRef.current;
      if (!current || !current.transactions[id]) return;
      const rec: Transaction = {
        ...current.transactions[id],
        cleared: !current.transactions[id].cleared,
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
      };
      const next: VaultState = {
        ...current,
        transactions: { ...current.transactions, [id]: rec },
      };
      await commitVault(next, { envelopes: [], accounts: [], transactions: [rec], scheduledItems: [] });
    },
    [commitVault, nextTimestamp]
  );

  const fillEnvelopes = useCallback(
    async (params: {
      book: Book;
      date: string;
      splits: TransactionSplit[];
      notes?: string;
    }): Promise<{ error?: string }> => {
      const nonZero = params.splits.filter((s) => s.amountCents > 0);
      if (nonZero.length === 0) {
        return { error: 'Enter at least one envelope amount to fill.' };
      }
      const totalCents = nonZero.reduce((sum, s) => sum + s.amountCents, 0);
      const res = await saveTransaction({
        book: params.book,
        kind: 'fill',
        date: params.date,
        payee: 'Envelope Fill',
        amountCents: totalCents,
        splits: nonZero,
        notes: params.notes ?? '',
        cleared: true,
      });
      return res.error ? { error: res.error } : {};
    },
    [saveTransaction]
  );

  const saveScheduledItem = useCallback(
    async (input: ScheduledInput): Promise<ScheduledItem> => {
      const current = vaultRef.current;
      if (!current) throw new Error('Vault not ready');
      const rec: ScheduledItem = {
        ...input,
        id: input.id ?? makeId('sched'),
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
        deleted: false,
      };
      const next: VaultState = {
        ...current,
        scheduledItems: { ...current.scheduledItems, [rec.id]: rec },
      };
      await commitVault(next, { envelopes: [], accounts: [], transactions: [], scheduledItems: [rec] });
      return rec;
    },
    [commitVault, nextTimestamp]
  );

  const deleteScheduledItem = useCallback(
    async (id: string) => {
      const current = vaultRef.current;
      if (!current || !current.scheduledItems[id]) return;
      const rec: ScheduledItem = {
        ...current.scheduledItems[id],
        deleted: true,
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
      };
      const next: VaultState = {
        ...current,
        scheduledItems: { ...current.scheduledItems, [id]: rec },
      };
      await commitVault(next, { envelopes: [], accounts: [], transactions: [], scheduledItems: [rec] });
    },
    [commitVault, nextTimestamp]
  );

  const postDueScheduledNow = useCallback(async (): Promise<number> => {
    const current = vaultRef.current;
    if (!current) return 0;
    const due = materialiseDueScheduled(
      Object.values(current.scheduledItems),
      Object.values(current.transactions),
      todayIso(),
      deviceIdRef.current,
      nextTimestamp()
    );
    if (due.newTransactions.length === 0 && due.updatedItems.length === 0) return 0;

    const nextTxs = { ...current.transactions };
    for (const tx of due.newTransactions) nextTxs[tx.id] = tx;
    const nextItems = { ...current.scheduledItems };
    for (const item of due.updatedItems) nextItems[item.id] = item;

    await commitVault(
      { ...current, transactions: nextTxs, scheduledItems: nextItems },
      {
        envelopes: [],
        accounts: [],
        transactions: due.newTransactions,
        scheduledItems: due.updatedItems,
      }
    );
    return due.newTransactions.length;
  }, [commitVault, nextTimestamp]);

  const updateCurrency = useCallback(
    async (currency: string) => {
      const current = vaultRef.current;
      if (!current) return;
      const settings = {
        ...current.settings,
        currency,
        updatedAt: nextTimestamp(),
        deviceId: deviceIdRef.current,
      };
      await commitVault(
        { ...current, settings },
        { envelopes: [], accounts: [], transactions: [], scheduledItems: [], settings }
      );
    },
    [commitVault, nextTimestamp]
  );

  const createHouseholdRoom = useCallback(async (): Promise<SyncCredentials> => {
    const creds = generateRoomCredentials();
    await saveSyncCredentials(creds);
    setSyncCredentials(creds);
    await p2pRef.current?.connect(creds);
    return creds;
  }, []);

  const joinHouseholdRoom = useCallback(async (creds: SyncCredentials) => {
    await saveSyncCredentials(creds);
    setSyncCredentials(creds);
    await p2pRef.current?.connect(creds);
  }, []);

  const leaveHouseholdRoom = useCallback(async () => {
    await saveSyncCredentials(null);
    setSyncCredentials(null);
    p2pRef.current?.disconnect();
    setSyncStatus('unpaired');
  }, []);

  const triggerSyncNow = useCallback(async () => {
    if (!syncCredentials) return;
    if (peerCount > 0) {
      await p2pRef.current?.requestSync();
      setLastSyncedAt(Date.now());
    } else {
      await p2pRef.current?.connect(syncCredentials);
    }
  }, [peerCount, syncCredentials]);

  const exportSyncSnapshot = useCallback(async (): Promise<string> => {
    const current = vaultRef.current;
    if (!current) throw new Error('Vault not ready');
    let creds = syncCredentials;
    if (!creds) {
      creds = await createHouseholdRoom();
    }
    return exportEncryptedSnapshot(current, creds);
  }, [createHouseholdRoom, syncCredentials]);

  const importSyncSnapshot = useCallback(
    async (jsonText: string, passphrase?: string): Promise<void> => {
      const current = vaultRef.current;
      if (!current) throw new Error('Vault not ready');
      const secret = passphrase ?? syncCredentials?.passphrase;
      if (!secret) {
        throw new Error('Enter your household passphrase to import this encrypted sync file.');
      }
      const incoming = await importEncryptedSnapshot(jsonText, secret);
      const merged = mergeVaultState(current, incoming);
      const delta = computeDelta(merged, buildManifest(current));
      await commitVault(merged, delta);
      setLastSyncedAt(Date.now());
    },
    [commitVault, syncCredentials]
  );

  const exportJsonBackup = useCallback((): string => {
    const current = vaultRef.current;
    if (!current) throw new Error('Vault not ready');
    return exportPlainBackup(current);
  }, []);

  const restoreJsonBackup = useCallback(
    async (jsonText: string): Promise<void> => {
      const restored = parsePlainBackup(jsonText);
      const freshTs = nextTimestamp();
      const devId = deviceIdRef.current;

      const restampCol = <T extends { id: string; updatedAt: number; deviceId: string }>(
        col: Record<string, T>
      ): Record<string, T> => {
        const out: Record<string, T> = {};
        for (const [id, rec] of Object.entries(col)) {
          out[id] = { ...rec, updatedAt: freshTs, deviceId: devId };
        }
        return out;
      };

      const freshVault: VaultState = {
        envelopes: restampCol(restored.envelopes),
        accounts: restampCol(restored.accounts),
        transactions: restampCol(restored.transactions),
        scheduledItems: restampCol(restored.scheduledItems),
        settings: { ...restored.settings, updatedAt: freshTs, deviceId: devId },
      };

      // Fresh Vault Restore: unpair old room and clear lastSyncedAt so older backup cannot be overwritten
      await saveSyncCredentials(null);
      setSyncCredentials(null);
      setLastSyncedAt(null);
      p2pRef.current?.disconnect();
      setSyncStatus('unpaired');
      await commitVault(freshVault);
    },
    [commitVault, nextTimestamp]
  );

  const importGoodbudgetCsvFile = useCallback(
    async (csvText: string, book: Book) => {
      const current = vaultRef.current;
      if (!current) throw new Error('Vault not ready');
      const result = importGoodbudgetCsv(
        csvText,
        current,
        book,
        deviceIdRef.current,
        nextTimestamp()
      );
      if (result.importedCount > 0 || result.createdEnvelopes.length > 0 || result.createdAccounts.length > 0) {
        await commitVault(result.nextVault, result.delta);
      }
      return {
        importedCount: result.importedCount,
        skippedCount: result.skippedCount,
        createdEnvelopes: result.createdEnvelopes,
        createdAccounts: result.createdAccounts,
      };
    },
    [commitVault, nextTimestamp]
  );

  return (
    <BudgetContext.Provider
      value={{
        ready,
        vault,
        activeBook,
        setActiveBook,
        syncStatus,
        syncError,
        peerCount,
        lastSyncedAt,
        syncCredentials,
        saveEnvelope,
        deleteEnvelope,
        saveAccount,
        deleteAccount,
        saveTransaction,
        deleteTransaction,
        toggleTransactionCleared,
        fillEnvelopes,
        saveScheduledItem,
        deleteScheduledItem,
        postDueScheduledNow,
        updateCurrency,
        createHouseholdRoom,
        joinHouseholdRoom,
        leaveHouseholdRoom,
        triggerSyncNow,
        exportSyncSnapshot,
        importSyncSnapshot,
        exportJsonBackup,
        restoreJsonBackup,
        importGoodbudgetCsvFile,
      }}
    >
      {children}
    </BudgetContext.Provider>
  );
}

export function useBudgetStore(): BudgetStoreValue {
  const ctx = useContext(BudgetContext);
  if (!ctx) throw new Error('useBudgetStore must be used inside BudgetProvider');
  return ctx;
}
