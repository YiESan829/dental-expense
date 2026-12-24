import React, { useMemo, useState } from 'react';
import { Plus, Scale, Pencil, Trash2, CheckCircle2, Circle } from 'lucide-react';
import type { Account, AccountType } from '../domain/types';
import { computeAccountBalances } from '../domain/ledger';
import { todayIso } from '../domain/date';
import { centsToInput, formatCents, parseSignedCents } from '../domain/money';
import { useBudgetStore } from '../store/useBudgetStore';

export function AccountsView() {
  const { vault, activeBook, saveAccount, deleteAccount, toggleTransactionCleared, saveTransaction } =
    useBudgetStore();
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [reconciling, setReconciling] = useState<Account | null>(null);

  const currency = vault?.settings.currency ?? 'USD';

  const accounts = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.accounts).filter((a) => !a.deleted && !a.archived && a.book === activeBook);
  }, [vault, activeBook]);

  const transactions = useMemo(() => (vault ? Object.values(vault.transactions) : []), [vault]);

  const balances = useMemo(
    () => computeAccountBalances(accounts, transactions, activeBook),
    [accounts, transactions, activeBook]
  );

  const totalNetCents = accounts.reduce(
    (sum, acc) => sum + (balances[acc.id]?.currentCents ?? acc.openingBalanceCents),
    0
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-slate-900 text-white p-4 shadow-sm flex items-center justify-between">
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-400">
            {activeBook === 'dental' ? 'Dental' : 'Household'} Net Balance
          </div>
          <div className="text-2xl font-bold mt-0.5">{formatCents(totalNetCents, currency)}</div>
        </div>
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="inline-flex items-center gap-1 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold px-3 py-2"
        >
          <Plus className="h-4 w-4" />
          <span>Add Account</span>
        </button>
      </div>

      <div className="space-y-2.5">
        {accounts.map((acc) => {
          const bal = balances[acc.id] ?? {
            currentCents: acc.openingBalanceCents,
            clearedCents: acc.openingBalanceCents,
          };
          return (
            <div
              key={acc.id}
              className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-xs space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-900">{acc.name}</div>
                  <div className="text-xs text-slate-500 capitalize">{acc.type} account</div>
                </div>
                <div className="text-right">
                  <div
                    className={`font-bold text-base ${
                      bal.currentCents < 0 ? 'text-rose-600' : 'text-slate-900'
                    }`}
                  >
                    {formatCents(bal.currentCents, currency)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Cleared: {formatCents(bal.clearedCents, currency)}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReconciling(acc)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 px-2 py-1 rounded-lg hover:bg-teal-50"
                >
                  <Scale className="h-3.5 w-3.5" />
                  <span>Reconcile</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(acc)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg hover:bg-slate-100"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {editing && (
        <AccountFormModal
          initial={editing === 'new' ? null : editing}
          book={activeBook}
          onSave={async (input) => {
            await saveAccount(input);
            setEditing(null);
          }}
          onDelete={
            editing !== 'new'
              ? async () => {
                  await deleteAccount(editing.id);
                  setEditing(null);
                }
              : undefined
          }
          onClose={() => setEditing(null)}
        />
      )}

      {reconciling && (
        <ReconcileModal
          account={reconciling}
          currency={currency}
          clearedCents={balances[reconciling.id]?.clearedCents ?? reconciling.openingBalanceCents}
          transactions={transactions.filter(
            (t) =>
              !t.deleted &&
              t.book === activeBook &&
              (t.accountId === reconciling.id || t.toAccountId === reconciling.id)
          )}
          onToggleCleared={toggleTransactionCleared}
          onPostAdjustment={async (diffCents) => {
            const today = todayIso();
            await saveTransaction({
              book: activeBook,
              kind: diffCents > 0 ? 'income' : 'expense',
              date: today,
              payee: 'Reconciliation Adjustment',
              amountCents: Math.abs(diffCents),
              accountId: reconciling.id,
              splits: [{ envelopeId: 'unallocated', amountCents: Math.abs(diffCents) }],
              notes: `Reconciled ${reconciling.name}`,
              cleared: true,
              isReconciliationAdjustment: true,
            });
            setReconciling(null);
          }}
          onClose={() => setReconciling(null)}
        />
      )}
    </div>
  );
}

function AccountFormModal({
  initial,
  book,
  onSave,
  onDelete,
  onClose,
}: {
  initial: Account | null;
  book: 'household' | 'dental';
  onSave: (input: Omit<Account, 'id' | 'updatedAt' | 'deviceId' | 'deleted'> & { id?: string }) => Promise<void>;
  onDelete?: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [type, setType] = useState<AccountType>(initial?.type ?? 'checking');
  const [openingStr, setOpeningStr] = useState(
    initial ? centsToInput(initial.openingBalanceCents) : '0.00'
  );
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Account name is required.');
      return;
    }
    const opening = parseSignedCents(openingStr);
    if (opening === null) {
      setError('Enter a valid opening balance (use negative for credit card debt).');
      return;
    }
    await onSave({
      id: initial?.id,
      book,
      name: name.trim(),
      type,
      openingBalanceCents: opening,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-2">
      <div className="bg-white rounded-2xl w-full max-w-md p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">{initial ? 'Edit Account' : 'New Account'}</h3>
          <button type="button" onClick={onClose} className="text-sm text-slate-500">
            Cancel
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="acc-name" className="block text-xs font-semibold text-slate-600 mb-1">
              Account Name
            </label>
            <input
              id="acc-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. HSA / Checking"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="acc-type" className="block text-xs font-semibold text-slate-600 mb-1">
              Type
            </label>
            <select
              id="acc-type"
              value={type}
              onChange={(e) => setType(e.target.value as AccountType)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="checking">Checking</option>
              <option value="savings">Savings</option>
              <option value="credit">Credit Card</option>
              <option value="cash">Cash</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label htmlFor="acc-opening" className="block text-xs font-semibold text-slate-600 mb-1">
              Opening Balance (use negative for Credit Card balance owed)
            </label>
            <input
              id="acc-opening"
              inputMode="text"
              value={openingStr}
              onChange={(e) => setOpeningStr(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {error && <p className="text-xs text-rose-600">{error}</p>}
          <div className="flex items-center justify-between pt-2">
            {onDelete ? (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600"
              >
                <Trash2 className="h-4 w-4" /> Delete
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm px-5 py-2.5"
            >
              Save Account
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ReconcileModal({
  account,
  currency,
  clearedCents,
  transactions,
  onToggleCleared,
  onPostAdjustment,
  onClose,
}: {
  account: Account;
  currency: string;
  clearedCents: number;
  transactions: Array<{
    id: string;
    date: string;
    payee: string;
    kind: string;
    amountCents: number;
    accountId?: string;
    toAccountId?: string;
    cleared: boolean;
    updatedAt: number;
  }>;
  onToggleCleared: (id: string) => Promise<void>;
  onPostAdjustment: (diffCents: number) => Promise<void>;
  onClose: () => void;
}) {
  const [statementStr, setStatementStr] = useState(centsToInput(clearedCents));
  const parsedStatement = parseSignedCents(statementStr);
  const diffCents = parsedStatement !== null ? parsedStatement - clearedCents : null;

  const sortedTxs = [...transactions].sort((a, b) =>
    b.date !== a.date ? b.date.localeCompare(a.date) : b.updatedAt - a.updatedAt
  );

  const signedImpact = (tx: (typeof sortedTxs)[number]): number => {
    if (tx.kind === 'income') return tx.amountCents;
    if (tx.kind === 'expense') return -tx.amountCents;
    if (tx.kind === 'account_transfer' || tx.kind === 'debt_payment') {
      if (tx.toAccountId === account.id) return tx.amountCents;
      if (tx.accountId === account.id) return -tx.amountCents;
    }
    return 0;
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-2">
      <div className="bg-white rounded-2xl w-full max-w-md max-h-[90vh] flex flex-col shadow-xl">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold">Reconcile {account.name}</h3>
          <button type="button" onClick={onClose} className="text-sm text-slate-500">
            Done
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          <div>
            <label htmlFor="rec-stmt" className="block text-xs font-semibold text-slate-600 mb-1">
              Statement Balance
            </label>
            <input
              id="rec-stmt"
              inputMode="text"
              value={statementStr}
              onChange={(e) => setStatementStr(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
            />
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between text-xs">
            <div>
              <div className="text-slate-500">Cleared Balance</div>
              <div className="font-bold text-sm text-slate-900">{formatCents(clearedCents, currency)}</div>
            </div>
            <div className="text-right">
              <div className="text-slate-500">Difference</div>
              <div
                className={`font-bold text-sm ${
                  diffCents === 0 ? 'text-emerald-600' : diffCents === null ? 'text-slate-400' : 'text-amber-600'
                }`}
              >
                {diffCents === null ? '—' : formatCents(diffCents, currency)}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            {sortedTxs.map((tx) => {
              const impact = signedImpact(tx);
              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => void onToggleCleared(tx.id)}
                  className="w-full flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {tx.cleared ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Circle className="h-4 w-4 text-slate-400 shrink-0" />
                    )}
                    <span className="text-left min-w-0">
                      <span className="block font-medium text-slate-800 truncate">{tx.payee}</span>
                      <span className="block text-[10px] text-slate-400">{tx.date}</span>
                    </span>
                  </span>
                  <span
                    className={`font-semibold shrink-0 ${
                      impact > 0 ? 'text-emerald-600' : 'text-slate-700'
                    }`}
                  >
                    {impact > 0 ? '+' : ''}
                    {formatCents(impact, currency)}
                  </span>
                </button>
              );
            })}
          </div>

          {diffCents !== null && diffCents !== 0 && (
            <button
              type="button"
              onClick={() => void onPostAdjustment(diffCents)}
              className="w-full rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold text-sm py-2.5"
            >
              Post {formatCents(diffCents, currency)} Adjustment
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
