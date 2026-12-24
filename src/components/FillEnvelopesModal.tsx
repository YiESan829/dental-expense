import React, { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { computeEnvelopeBalances, computeUnallocatedCents } from '../domain/ledger';
import { todayIso } from '../domain/date';
import { centsToInput, formatCents, parseCents } from '../domain/money';
import { useBudgetStore } from '../store/useBudgetStore';

interface FillEnvelopesModalProps {
  onClose: () => void;
}

export function FillEnvelopesModal({ onClose }: FillEnvelopesModalProps) {
  const { vault, activeBook, fillEnvelopes } = useBudgetStore();
  const [mode, setMode] = useState<'add' | 'set'>('add');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const currency = vault?.settings.currency ?? 'USD';

  const envelopes = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.envelopes)
      .filter((e) => !e.deleted && !e.archived && e.book === activeBook)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [vault, activeBook]);

  const accounts = useMemo(
    () => (vault ? Object.values(vault.accounts).filter((a) => !a.deleted && a.book === activeBook) : []),
    [vault, activeBook]
  );
  const transactions = useMemo(() => (vault ? Object.values(vault.transactions) : []), [vault]);

  const unallocated = useMemo(
    () => computeUnallocatedCents(accounts, transactions, activeBook),
    [accounts, transactions, activeBook]
  );

  const envBalances = useMemo(
    () => computeEnvelopeBalances(envelopes, transactions, activeBook),
    [envelopes, transactions, activeBook]
  );

  const computedSplits = useMemo(() => {
    return envelopes
      .map((env) => {
        const raw = amounts[env.id] ?? '';
        const parsed = parseCents(raw);
        if (parsed === null || (mode === 'add' && parsed <= 0)) return null;
        if (mode === 'add') {
          return { envelopeId: env.id, amountCents: parsed };
        }
        const current = envBalances[env.id]?.availableCents ?? 0;
        const delta = Math.max(0, parsed - current);
        return delta > 0 ? { envelopeId: env.id, amountCents: delta } : null;
      })
      .filter((x): x is { envelopeId: string; amountCents: number } => x !== null);
  }, [amounts, envelopes, envBalances, mode]);

  const totalFill = computedSplits.reduce((s, x) => s + x.amountCents, 0);
  const remainingUnallocated = unallocated - totalFill;

  const handleFillAllToBudget = () => {
    const next: Record<string, string> = {};
    for (const env of envelopes) {
      if (env.budgetCents > 0) {
        next[env.id] = centsToInput(env.budgetCents);
      }
    }
    setAmounts(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const today = todayIso();
    const res = await fillEnvelopes({
      book: activeBook,
      date: today,
      splits: computedSplits,
      notes,
    });
    if (res.error) {
      setError(res.error);
      return;
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-2">
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-xl">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold">
              Fill {activeBook === 'dental' ? 'Dental' : 'Household'} Envelopes
            </h3>
            <p className="text-xs text-slate-500">
              Unallocated after fill:{' '}
              <span className={remainingUnallocated < 0 ? 'text-rose-600 font-semibold' : 'text-teal-700 font-semibold'}>
                {formatCents(remainingUnallocated, currency)}
              </span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800">
            Cancel
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setMode('add')}
                className={`px-3 py-1.5 rounded-md ${mode === 'add' ? 'bg-white text-teal-700 shadow-xs' : 'text-slate-600'}`}
              >
                Add Amount
              </button>
              <button
                type="button"
                onClick={() => setMode('set')}
                className={`px-3 py-1.5 rounded-md ${mode === 'set' ? 'bg-white text-teal-700 shadow-xs' : 'text-slate-600'}`}
              >
                Set To Target
              </button>
            </div>
            <button
              type="button"
              onClick={handleFillAllToBudget}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-50 text-teal-700 hover:bg-teal-100 px-3 py-1.5 text-xs font-semibold"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Fill All to Budget</span>
            </button>
          </div>

          <div className="space-y-2">
            {envelopes.map((env) => {
              const cur = envBalances[env.id]?.availableCents ?? 0;
              return (
                <div
                  key={env.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-sm truncate">{env.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Now: {formatCents(cur, currency)} · Budget: {formatCents(env.budgetCents, currency)}
                    </div>
                  </div>
                  <input
                    aria-label={`Fill ${env.name}`}
                    inputMode="decimal"
                    value={amounts[env.id] ?? ''}
                    onChange={(e) => setAmounts((prev) => ({ ...prev, [env.id]: e.target.value }))}
                    placeholder="0.00"
                    className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-right"
                  />
                </div>
              );
            })}
          </div>

          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional note (e.g. Dec Paycheck)"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />

          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}

          <div className="pt-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-700">
              Total Fill: {formatCents(totalFill, currency)}
            </span>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm px-5 py-2.5"
            >
              Confirm Fill
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
