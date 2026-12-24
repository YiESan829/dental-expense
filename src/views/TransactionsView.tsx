import { useEffect, useMemo, useState } from 'react';
import { Search, CheckCircle2, Circle } from 'lucide-react';
import type { Transaction } from '../domain/types';
import { formatCents } from '../domain/money';
import { useBudgetStore } from '../store/useBudgetStore';

interface TransactionsViewProps {
  onEditTransaction: (tx: Transaction) => void;
}

export function TransactionsView({ onEditTransaction }: TransactionsViewProps) {
  const { vault, activeBook, toggleTransactionCleared } = useBudgetStore();
  const [query, setQuery] = useState('');
  const [envelopeFilter, setEnvelopeFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');

  useEffect(() => {
    setEnvelopeFilter('all');
    setAccountFilter('all');
  }, [activeBook]);

  const currency = vault?.settings.currency ?? 'USD';

  const envelopes = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.envelopes).filter((e) => !e.deleted && !e.archived && e.book === activeBook);
  }, [vault, activeBook]);

  const accounts = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.accounts).filter((a) => !a.deleted && !a.archived && a.book === activeBook);
  }, [vault, activeBook]);

  const envelopeMap = useMemo(() => {
    const m: Record<string, string> = { unallocated: 'Unallocated' };
    if (!vault) return m;
    for (const e of Object.values(vault.envelopes)) {
      if (e.book !== activeBook) continue;
      const suffix = e.deleted ? ' (deleted)' : e.archived ? ' (archived)' : '';
      m[e.id] = `${e.name}${suffix}`;
    }
    return m;
  }, [vault, activeBook]);

  const accountMap = useMemo(() => {
    const m: Record<string, string> = {};
    if (!vault) return m;
    for (const a of Object.values(vault.accounts)) {
      if (a.book !== activeBook) continue;
      const suffix = a.deleted ? ' (deleted)' : a.archived ? ' (archived)' : '';
      m[a.id] = `${a.name}${suffix}`;
    }
    return m;
  }, [vault, activeBook]);

  const transactions = useMemo(() => {
    if (!vault) return [];
    const q = query.trim().toLowerCase();
    return Object.values(vault.transactions)
      .filter((t) => !t.deleted && t.book === activeBook)
      .filter((t) => {
        if (envelopeFilter !== 'all') {
          const matchesSplit = t.splits.some((s) => s.envelopeId === envelopeFilter);
          const matchesTransfer =
            t.fromEnvelopeId === envelopeFilter || t.toEnvelopeId === envelopeFilter;
          if (!matchesSplit && !matchesTransfer) return false;
        }
        if (accountFilter !== 'all') {
          if (t.accountId !== accountFilter && t.toAccountId !== accountFilter) return false;
        }
        if (q) {
          const hay = `${t.payee} ${t.notes} ${t.date}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.date !== a.date ? b.date.localeCompare(a.date) : b.updatedAt - a.updatedAt));
  }, [vault, activeBook, query, envelopeFilter, accountFilter]);

  const describeEnvelopes = (tx: Transaction): string => {
    if (tx.kind === 'envelope_transfer') {
      return `${envelopeMap[tx.fromEnvelopeId ?? 'unallocated'] ?? 'Unallocated'} → ${
        envelopeMap[tx.toEnvelopeId ?? 'unallocated'] ?? 'Unallocated'
      }`;
    }
    if (tx.kind === 'account_transfer') {
      return `${accountMap[tx.accountId ?? ''] ?? 'Account'} → ${accountMap[tx.toAccountId ?? ''] ?? 'Account'}`;
    }
    if (tx.splits.length > 1) {
      return `Split (${tx.splits.length} envelopes)`;
    }
    return envelopeMap[tx.splits[0]?.envelopeId ?? 'unallocated'] ?? 'Unallocated';
  };

  return (
    <div className="space-y-3">
      {/* Search & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2 shadow-xs">
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search payee, notes, date..."
            className="w-full rounded-xl bg-slate-50 border border-slate-200 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="Filter by envelope"
            value={envelopeFilter}
            onChange={(e) => setEnvelopeFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">All Envelopes</option>
            <option value="unallocated">Unallocated</option>
            {envelopes.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by account"
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">All Accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Transaction List */}
      <div className="space-y-2">
        {transactions.length === 0 ? (
          <div className="text-center py-12 text-slate-400 text-sm">
            No {activeBook} transactions yet. Tap <span className="font-bold text-teal-700">+</span> to add one.
          </div>
        ) : (
          transactions.map((tx) => {
            const isOutflow = tx.kind === 'expense' || tx.kind === 'debt_payment';
            const isInflow = tx.kind === 'income';
            const amountClass = isInflow
              ? 'text-emerald-600'
              : isOutflow
                ? 'text-slate-900'
                : 'text-teal-700';

            return (
              <div
                key={tx.id}
                className="bg-white rounded-xl border border-slate-200 p-3 flex items-center gap-3 shadow-xs"
              >
                <button
                  type="button"
                  onClick={() => void toggleTransactionCleared(tx.id)}
                  aria-label={tx.cleared ? 'Mark uncleared' : 'Mark cleared'}
                  className="text-slate-400 hover:text-teal-600 shrink-0"
                >
                  {tx.cleared ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                  ) : (
                    <Circle className="h-5 w-5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onEditTransaction(tx)}
                  className="flex-1 text-left min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 truncate">{tx.payee}</span>
                    <span className={`font-bold text-sm shrink-0 ${amountClass}`}>
                      {isInflow ? '+' : isOutflow ? '-' : ''}
                      {formatCents(tx.amountCents, currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500 mt-0.5 gap-2">
                    <span className="truncate">{describeEnvelopes(tx)}</span>
                    <span className="shrink-0">{tx.date}</span>
                  </div>
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
