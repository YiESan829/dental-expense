import React from 'react';
import {
  Wallet,
  ReceiptText,
  Landmark,
  PieChart,
  RefreshCw,
  Plus,
  Home,
  Stethoscope,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useBudgetStore } from '../store/useBudgetStore';

export type MainTab = 'envelopes' | 'transactions' | 'accounts' | 'reports' | 'sync';

interface AppShellProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  onQuickAdd: () => void;
  children: React.ReactNode;
}

export function AppShell({ activeTab, onSelectTab, onQuickAdd, children }: AppShellProps) {
  const { activeBook, setActiveBook, syncStatus, peerCount } = useBudgetStore();

  const syncLabel =
    syncStatus === 'connected'
      ? `${peerCount} synced`
      : syncStatus === 'syncing'
        ? 'Syncing'
        : syncStatus === 'connecting'
          ? 'Waiting'
          : syncStatus === 'offline'
            ? 'Offline'
            : 'Local';

  const syncDot =
    syncStatus === 'connected'
      ? 'bg-emerald-400'
      : syncStatus === 'syncing' || syncStatus === 'connecting'
        ? 'bg-amber-400'
        : 'bg-slate-400';

  const navItems: Array<{ id: MainTab; label: string; icon: React.ReactNode }> = [
    { id: 'envelopes', label: 'Envelopes', icon: <Wallet className="h-5 w-5" /> },
    { id: 'transactions', label: 'Transactions', icon: <ReceiptText className="h-5 w-5" /> },
    { id: 'accounts', label: 'Accounts', icon: <Landmark className="h-5 w-5" /> },
    { id: 'reports', label: 'Reports', icon: <PieChart className="h-5 w-5" /> },
    { id: 'sync', label: 'More', icon: <RefreshCw className="h-5 w-5" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col max-w-2xl mx-auto shadow-sm bg-white/40">
      {/* Sticky Top Header with Household | Dental Switcher */}
      <header className="sticky top-0 z-30 bg-teal-700 text-white shadow-sm px-3 safe-top pb-2.5">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2">
            <span className="font-semibold tracking-tight text-base">Envelope Budget</span>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('sync')}
            className="inline-flex items-center gap-1.5 rounded-full bg-teal-800/80 hover:bg-teal-800 px-2.5 py-1 text-xs font-medium text-teal-50 transition"
            aria-label="Sync status"
          >
            <span className={`h-2 w-2 rounded-full ${syncDot}`} />
            {syncStatus === 'offline' ? (
              <WifiOff className="h-3.5 w-3.5" />
            ) : (
              <Wifi className="h-3.5 w-3.5" />
            )}
            <span>{syncLabel}</span>
          </button>
        </div>

        {/* Household | Dental Segmented Switcher */}
        <div
          className="grid grid-cols-2 gap-1 rounded-xl bg-teal-800/70 p-1"
          role="tablist"
          aria-label="Expense Book"
        >
          <button
            type="button"
            role="button"
            aria-pressed={activeBook === 'household'}
            onClick={() => setActiveBook('household')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
              activeBook === 'household'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-teal-100 hover:text-white'
            }`}
          >
            <Home className="h-4 w-4" />
            <span>Household</span>
          </button>
          <button
            type="button"
            role="button"
            aria-pressed={activeBook === 'dental'}
            onClick={() => setActiveBook('dental')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
              activeBook === 'dental'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-teal-100 hover:text-white'
            }`}
          >
            <Stethoscope className="h-4 w-4" />
            <span>Dental</span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <main className="flex-1 px-3 py-4 pb-28">{children}</main>

      {/* Floating Quick-Add Button */}
      <button
        type="button"
        onClick={onQuickAdd}
        aria-label="Add Transaction"
        className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] right-4 sm:right-[max(1rem,calc(50%-20rem))] z-30 h-14 w-14 rounded-full bg-teal-600 hover:bg-teal-700 active:scale-95 text-white shadow-lg flex items-center justify-center transition"
      >
        <Plus className="h-7 w-7" />
      </button>

      {/* Bottom 5-Tab Navigation */}
      <nav
        aria-label="Main navigation"
        className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-slate-200 safe-bottom"
      >
        <div className="max-w-2xl mx-auto grid grid-cols-5">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex flex-col items-center justify-center py-2.5 text-[11px] font-medium transition ${
                  active ? 'text-teal-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {item.icon}
                <span className="mt-0.5">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
