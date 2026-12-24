import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { Transaction } from './domain/types';
import { BudgetProvider, useBudgetStore } from './store/useBudgetStore';
import { AppShell, type MainTab } from './components/AppShell';
import { EnvelopesView } from './views/EnvelopesView';
import { TransactionsView } from './views/TransactionsView';
import { AccountsView } from './views/AccountsView';
import { ReportsView } from './views/ReportsView';
import { SyncMoreView } from './views/SyncMoreView';
import { FillEnvelopesModal } from './components/FillEnvelopesModal';
import { TransactionModal } from './components/TransactionModal';
import {
  applyAppUpdate,
  checkForAppUpdate,
  type UpdateCheckResult,
} from './utils/updater';

function BudgetAppContent() {
  const { ready } = useBudgetStore();
  const [activeTab, setActiveTab] = useState<MainTab>('envelopes');
  const [fillOpen, setFillOpen] = useState(false);
  const [txModal, setTxModal] = useState<{ open: boolean; editing: Transaction | null }>({
    open: false,
    editing: null,
  });
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void checkForAppUpdate().then((res) => {
        if (active && res.status === 'update-available') {
          setAvailableUpdate(res);
        }
      });
    }, 1500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Loading your budget vault...
      </div>
    );
  }

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onQuickAdd={() => setTxModal({ open: true, editing: null })}
    >
      {availableUpdate && !updateDismissed && (
        <div className="mb-3 rounded-xl bg-teal-50 border border-teal-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-teal-900">
          <div className="min-w-0">
            <span className="font-semibold">Update v{availableUpdate.latestVersion} available</span>
            <span className="text-teal-700 ml-1">
              ({Capacitor.isNativePlatform() ? 'Android APK' : 'Web App'})
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void applyAppUpdate(availableUpdate)}
              className="rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold px-2.5 py-1"
            >
              Update
            </button>
            <button
              type="button"
              onClick={() => setUpdateDismissed(true)}
              className="text-teal-700 hover:text-teal-900 font-medium"
            >
              Later
            </button>
          </div>
        </div>
      )}

      {activeTab === 'envelopes' && <EnvelopesView onOpenFill={() => setFillOpen(true)} />}
      {activeTab === 'transactions' && (
        <TransactionsView onEditTransaction={(tx) => setTxModal({ open: true, editing: tx })} />
      )}
      {activeTab === 'accounts' && <AccountsView />}
      {activeTab === 'reports' && <ReportsView />}
      {activeTab === 'sync' && <SyncMoreView />}

      {fillOpen && <FillEnvelopesModal onClose={() => setFillOpen(false)} />}
      {txModal.open && (
        <TransactionModal
          key={txModal.editing?.id ?? 'new'}
          initial={txModal.editing}
          onClose={() => setTxModal({ open: false, editing: null })}
        />
      )}
    </AppShell>
  );
}

export function App() {
  return (
    <BudgetProvider>
      <BudgetAppContent />
    </BudgetProvider>
  );
}

export default App;
