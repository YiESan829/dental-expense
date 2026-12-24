import { useState } from 'react';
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

function BudgetAppContent() {
  const { ready } = useBudgetStore();
  const [activeTab, setActiveTab] = useState<MainTab>('envelopes');
  const [fillOpen, setFillOpen] = useState(false);
  const [txModal, setTxModal] = useState<{ open: boolean; editing: Transaction | null }>({
    open: false,
    editing: null,
  });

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
