import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, ArrowDownCircle, Target, CreditCard } from 'lucide-react';
import type { BudgetPeriod, Envelope, EnvelopeKind } from '../domain/types';
import { computeEnvelopeBalances, computeUnallocatedCents } from '../domain/ledger';
import { centsToInput, formatCents, parseCents } from '../domain/money';
import { useBudgetStore } from '../store/useBudgetStore';

interface EnvelopesViewProps {
  onOpenFill: () => void;
}

export function EnvelopesView({ onOpenFill }: EnvelopesViewProps) {
  const { vault, activeBook, saveEnvelope, deleteEnvelope } = useBudgetStore();
  const [editing, setEditing] = useState<Envelope | 'new' | null>(null);

  const currency = vault?.settings.currency ?? 'USD';

  const envelopes = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.envelopes)
      .filter((e) => !e.deleted && !e.archived && e.book === activeBook)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [vault, activeBook]);

  const accounts = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.accounts).filter((a) => !a.deleted && a.book === activeBook);
  }, [vault, activeBook]);

  const transactions = useMemo(() => (vault ? Object.values(vault.transactions) : []), [vault]);

  const unallocatedCents = useMemo(
    () => computeUnallocatedCents(accounts, transactions, activeBook),
    [accounts, transactions, activeBook]
  );

  const balances = useMemo(
    () => computeEnvelopeBalances(envelopes, transactions, activeBook),
    [envelopes, transactions, activeBook]
  );

  const regularEnvs = envelopes.filter((e) => e.kind === 'regular');
  const goalEnvs = envelopes.filter((e) => e.kind === 'goal');
  const debtEnvs = envelopes.filter((e) => e.kind === 'debt');

  const totalBudgeted = envelopes.reduce((sum, e) => sum + e.budgetCents, 0);
  const totalAvailable = envelopes.reduce((sum, e) => sum + (balances[e.id]?.availableCents ?? 0), 0);

  const renderEnvelopeRow = (env: Envelope) => {
    const bal = balances[env.id] ?? { availableCents: 0, spentThisMonthCents: 0 };
    const denom = env.kind === 'goal' ? env.goalTargetCents || env.budgetCents || 1 : env.budgetCents || 1;
    const rawPct =
      env.kind === 'debt' && env.startingDebtCents
        ? Math.min(100, Math.max(0, Math.round(((env.startingDebtCents - (bal.remainingDebtCents ?? 0)) / env.startingDebtCents) * 100)))
        : Math.min(100, Math.max(0, Math.round((bal.availableCents / denom) * 100)));

    const barColor =
      bal.availableCents < 0
        ? 'bg-rose-500'
        : env.kind === 'regular' && env.budgetCents > 0 && bal.availableCents < env.budgetCents * 0.25
          ? 'bg-amber-500'
          : 'bg-emerald-500';

    return (
      <div
        key={env.id}
        className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-xs flex flex-col gap-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
              {env.kind === 'goal' && <Target className="h-4 w-4 text-teal-600" />}
              {env.kind === 'debt' && <CreditCard className="h-4 w-4 text-rose-600" />}
              <span>{env.name}</span>
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {env.kind === 'goal'
                ? `Goal: ${formatCents(env.goalTargetCents ?? env.budgetCents, currency)}`
                : env.kind === 'debt'
                  ? `Remaining Debt: ${formatCents(bal.remainingDebtCents ?? 0, currency)}`
                  : `Budget: ${formatCents(env.budgetCents, currency)} / ${env.period}`}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-right">
              <div
                className={`font-bold text-sm ${
                  bal.availableCents < 0 ? 'text-rose-600' : 'text-slate-900'
                }`}
              >
                {formatCents(bal.availableCents, currency)}
              </div>
              <div className="text-[11px] text-slate-400">
                {env.kind === 'debt' ? 'set aside' : 'available'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEditing(env)}
              aria-label={`Edit ${env.name}`}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <Pencil className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${barColor}`}
            style={{ width: `${bal.availableCents < 0 ? 100 : rawPct}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Unallocated & Summary Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-teal-700 to-teal-800 text-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs uppercase tracking-wider text-teal-200 font-medium">
              {activeBook === 'dental' ? 'Dental' : 'Household'} Unallocated
            </div>
            <div className="text-2xl font-bold mt-0.5">{formatCents(unallocatedCents, currency)}</div>
          </div>
          <button
            type="button"
            onClick={onOpenFill}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white text-teal-800 hover:bg-teal-50 font-semibold text-sm px-3.5 py-2 shadow-xs transition"
          >
            <ArrowDownCircle className="h-4 w-4" />
            <span>Fill Envelopes</span>
          </button>
        </div>
        <div className="mt-3 pt-3 border-t border-teal-600/60 flex items-center justify-between text-xs text-teal-100">
          <span>In Envelopes: {formatCents(totalAvailable, currency)}</span>
          <span>Planned Budget: {formatCents(totalBudgeted, currency)}</span>
        </div>
      </div>

      {/* Add Envelope Button */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-600 uppercase tracking-wide">
          Regular Envelopes
        </h2>
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
        >
          <Plus className="h-4 w-4" />
          <span>New Envelope</span>
        </button>
      </div>

      <div className="space-y-2.5">
        {regularEnvs.length === 0 ? (
          <p className="text-sm text-slate-400 text-center py-4">No regular envelopes yet.</p>
        ) : (
          regularEnvs.map(renderEnvelopeRow)
        )}
      </div>

      {goalEnvs.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <h2 className="text-sm font-semibold text-slate-600 uppercase tracking-wide">
            Annual & Savings Goals
          </h2>
          {goalEnvs.map(renderEnvelopeRow)}
        </div>
      )}

      {debtEnvs.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <h2 className="text-sm font-semibold text-slate-600 uppercase tracking-wide">
            Debt Payoff
          </h2>
          {debtEnvs.map(renderEnvelopeRow)}
        </div>
      )}

      {editing && (
        <EnvelopeFormModal
          initial={editing === 'new' ? null : editing}
          book={activeBook}
          nextOrder={envelopes.length}
          creditAccounts={accounts.filter((a) => a.type === 'credit')}
          onSave={async (input) => {
            await saveEnvelope(input);
            setEditing(null);
          }}
          onDelete={
            editing !== 'new'
              ? async () => {
                  await deleteEnvelope(editing.id);
                  setEditing(null);
                }
              : undefined
          }
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function EnvelopeFormModal({
  initial,
  book,
  nextOrder,
  creditAccounts,
  onSave,
  onDelete,
  onClose,
}: {
  initial: Envelope | null;
  book: 'household' | 'dental';
  nextOrder: number;
  creditAccounts: Array<{ id: string; name: string }>;
  onSave: (input: Omit<Envelope, 'id' | 'updatedAt' | 'deviceId' | 'deleted'> & { id?: string }) => Promise<void>;
  onDelete?: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<EnvelopeKind>(initial?.kind ?? 'regular');
  const [budgetStr, setBudgetStr] = useState(initial ? centsToInput(initial.budgetCents) : '');
  const [period, setPeriod] = useState<BudgetPeriod>(initial?.period ?? 'monthly');
  const [goalStr, setGoalStr] = useState(
    initial?.goalTargetCents ? centsToInput(initial.goalTargetCents) : ''
  );
  const [debtStr, setDebtStr] = useState(
    initial?.startingDebtCents ? centsToInput(initial.startingDebtCents) : ''
  );
  const [linkedAccountId, setLinkedAccountId] = useState(initial?.linkedAccountId ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Envelope name is required.');
      return;
    }
    const budgetCents = parseCents(budgetStr || '0');
    if (budgetCents === null) {
      setError('Enter a valid budget amount.');
      return;
    }
    const goalTargetCents = kind === 'goal' ? parseCents(goalStr || '0') ?? 0 : undefined;
    const startingDebtCents = kind === 'debt' ? parseCents(debtStr || '0') ?? 0 : undefined;

    await onSave({
      id: initial?.id,
      book,
      name: name.trim(),
      kind,
      budgetCents,
      period,
      goalTargetCents,
      startingDebtCents,
      linkedAccountId: kind === 'debt' && linkedAccountId ? linkedAccountId : undefined,
      sortOrder: initial?.sortOrder ?? nextOrder,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-2">
      <div className="bg-white rounded-2xl w-full max-w-md p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">{initial ? 'Edit Envelope' : 'New Envelope'}</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 text-sm">
            Cancel
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1" htmlFor="env-name">
              Name
            </label>
            <input
              id="env-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Orthodontics or Groceries"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1" htmlFor="env-kind">
                Type
              </label>
              <select
                id="env-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as EnvelopeKind)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="regular">Regular</option>
                <option value="goal">Annual / Goal</option>
                <option value="debt">Debt Payoff</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1" htmlFor="env-period">
                Period
              </label>
              <select
                id="env-period"
                value={period}
                onChange={(e) => setPeriod(e.target.value as BudgetPeriod)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="monthly">Monthly</option>
                <option value="biweekly">Biweekly</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1" htmlFor="env-budget">
              {kind === 'debt' ? 'Planned Payment Budget' : 'Budget Amount'}
            </label>
            <input
              id="env-budget"
              inputMode="decimal"
              value={budgetStr}
              onChange={(e) => setBudgetStr(e.target.value)}
              placeholder="0.00"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {kind === 'goal' && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1" htmlFor="env-goal">
                Savings Goal Target
              </label>
              <input
                id="env-goal"
                inputMode="decimal"
                value={goalStr}
                onChange={(e) => setGoalStr(e.target.value)}
                placeholder="2000.00"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}

          {kind === 'debt' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1" htmlFor="env-debt">
                  Starting Debt Balance
                </label>
                <input
                  id="env-debt"
                  inputMode="decimal"
                  value={debtStr}
                  onChange={(e) => setDebtStr(e.target.value)}
                  placeholder="1500.00"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              {creditAccounts.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1" htmlFor="env-linked">
                    Linked Credit Account (optional)
                  </label>
                  <select
                    id="env-linked"
                    value={linkedAccountId}
                    onChange={(e) => setLinkedAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="">None (Standalone Debt)</option>
                    {creditAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}

          <div className="flex items-center justify-between pt-2">
            {onDelete ? (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700"
              >
                <Trash2 className="h-4 w-4" />
                <span>Delete</span>
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm px-5 py-2.5"
            >
              Save Envelope
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
