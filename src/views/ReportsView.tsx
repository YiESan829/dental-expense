import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { computeEnvelopeBalances } from '../domain/ledger';
import { buildTransactionsCsv } from '../domain/csv';
import { currentYearMonth, todayIso } from '../domain/date';
import { formatCents } from '../domain/money';
import { exportOrShareTextFile } from '../utils/fileExport';
import { useBudgetStore } from '../store/useBudgetStore';

const BAR_COLORS = [
  'bg-teal-600',
  'bg-emerald-500',
  'bg-sky-500',
  'bg-amber-500',
  'bg-rose-500',
  'bg-indigo-500',
  'bg-purple-500',
];

function lastNMonths(count: number): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    out.push(`${y}-${m}`);
  }
  return out;
}

export function ReportsView() {
  const { vault, activeBook } = useBudgetStore();
  const [scope, setScope] = useState<'current' | 'combined'>('current');
  const [selectedMonth, setSelectedMonth] = useState(() => currentYearMonth());

  const currency = vault?.settings.currency ?? 'USD';

  const allEnvelopes = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.envelopes).filter(
      (e) => scope === 'combined' || e.book === activeBook
    );
  }, [vault, activeBook, scope]);

  const envelopes = useMemo(
    () => allEnvelopes.filter((e) => !e.deleted),
    [allEnvelopes]
  );

  const transactions = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.transactions).filter(
      (t) => !t.deleted && (scope === 'combined' || t.book === activeBook)
    );
  }, [vault, activeBook, scope]);

  // Spending by envelope for selectedMonth (excluding reconciliation adjustments)
  const spendingBreakdown = useMemo(() => {
    const envNames: Record<string, string> = { unallocated: 'Unallocated' };
    for (const e of allEnvelopes) {
      const suffix = e.deleted ? ' (deleted)' : e.archived ? ' (archived)' : '';
      envNames[e.id] =
        scope === 'combined' ? `${e.name}${suffix} (${e.book})` : `${e.name}${suffix}`;
    }

    const totals: Record<string, number> = {};
    for (const tx of transactions) {
      if (tx.isReconciliationAdjustment) continue;
      if ((tx.kind !== 'expense' && tx.kind !== 'debt_payment') || !tx.date.startsWith(selectedMonth)) {
        continue;
      }
      for (const split of tx.splits) {
        totals[split.envelopeId] = (totals[split.envelopeId] ?? 0) + split.amountCents;
      }
    }

    const items = Object.entries(totals)
      .map(([id, cents]) => ({ id, name: envNames[id] ?? id, cents }))
      .sort((a, b) => b.cents - a.cents);
    const totalSpent = items.reduce((sum, i) => sum + i.cents, 0);
    return { items, totalSpent };
  }, [allEnvelopes, transactions, selectedMonth, scope]);

  // Income vs. Spending last 6 months (excluding reconciliation adjustments)
  const monthlySeries = useMemo(() => {
    const months = lastNMonths(6);
    const map: Record<string, { income: number; spending: number }> = {};
    for (const m of months) map[m] = { income: 0, spending: 0 };

    for (const tx of transactions) {
      if (tx.isReconciliationAdjustment) continue;
      const ym = tx.date.slice(0, 7);
      if (!map[ym]) continue;
      if (tx.kind === 'income') {
        map[ym].income += tx.amountCents;
      } else if (tx.kind === 'expense' || tx.kind === 'debt_payment') {
        map[ym].spending += tx.amountCents;
      }
    }
    const maxVal = Math.max(
      1,
      ...months.map((m) => Math.max(map[m].income, map[m].spending))
    );
    return { months, map, maxVal };
  }, [transactions]);

  // Goal & Debt progress
  const goalAndDebt = useMemo(() => {
    const hhBal = computeEnvelopeBalances(envelopes, transactions, 'household', selectedMonth);
    const dnBal = computeEnvelopeBalances(envelopes, transactions, 'dental', selectedMonth);
    return envelopes
      .filter((e) => !e.archived && (e.kind === 'goal' || e.kind === 'debt'))
      .map((e) => {
        const bal = (e.book === 'household' ? hhBal[e.id] : dnBal[e.id]) ?? {
          availableCents: 0,
          spentThisMonthCents: 0,
          remainingDebtCents: e.startingDebtCents ?? 0,
        };
        const target = e.kind === 'goal' ? e.goalTargetCents ?? e.budgetCents : e.startingDebtCents ?? 0;
        const current =
          e.kind === 'goal'
            ? bal.availableCents
            : Math.max(0, target - (bal.remainingDebtCents ?? 0));
        const pct = target > 0 ? Math.min(100, Math.max(0, Math.round((current / target) * 100))) : 0;
        return { env: e, current, target, pct };
      });
  }, [envelopes, transactions, selectedMonth]);

  const handleExportCsv = async () => {
    if (!vault) return;
    const csv = buildTransactionsCsv(
      Object.values(vault.transactions),
      Object.values(vault.envelopes),
      Object.values(vault.accounts),
      activeBook
    );
    await exportOrShareTextFile({
      filename: `${activeBook}-expenses-${todayIso()}.csv`,
      content: csv,
      mimeType: 'text/csv;charset=utf-8',
      shareTitle: `${activeBook === 'dental' ? 'Dental' : 'Household'} Expenses CSV`,
    });
  };

  return (
    <div className="space-y-4">
      {/* Scope & Export Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-2xl border border-slate-200 p-3 shadow-xs">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
          <button
            type="button"
            aria-pressed={scope === 'current'}
            onClick={() => setScope('current')}
            className={`px-3 py-1.5 rounded-md ${
              scope === 'current' ? 'bg-white text-teal-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            {activeBook === 'dental' ? 'Dental Only' : 'Household Only'}
          </button>
          <button
            type="button"
            aria-pressed={scope === 'combined'}
            onClick={() => setScope('combined')}
            className={`px-3 py-1.5 rounded-md ${
              scope === 'combined' ? 'bg-white text-teal-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Combined
          </button>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold px-3 py-2"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Spending by Envelope */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold text-slate-900 text-sm">Spending by Envelope</h2>
          <input
            type="month"
            aria-label="Report month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
          />
        </div>

        {spendingBreakdown.items.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">No spending recorded for {selectedMonth}.</p>
        ) : (
          <div className="space-y-2.5">
            <div className="text-xs text-slate-500">
              Total Spent: <span className="font-bold text-slate-900">{formatCents(spendingBreakdown.totalSpent, currency)}</span>
            </div>
            {spendingBreakdown.items.map((item, idx) => {
              const pct = Math.round((item.cents / spendingBreakdown.totalSpent) * 100);
              return (
                <div key={item.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{item.name}</span>
                    <span className="font-semibold text-slate-700">
                      {formatCents(item.cents, currency)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${BAR_COLORS[idx % BAR_COLORS.length]}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Income vs Spending */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900 text-sm">Income vs. Spending (6 Months)</h2>
          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Income
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-500" /> Spending
            </span>
          </div>
        </div>

        <div className="grid grid-cols-6 gap-2 items-end h-36 pt-2">
          {monthlySeries.months.map((m) => {
            const { income, spending } = monthlySeries.map[m];
            const incH = Math.round((income / monthlySeries.maxVal) * 100);
            const spdH = Math.round((spending / monthlySeries.maxVal) * 100);
            return (
              <div key={m} className="flex flex-col items-center gap-1 h-full justify-end">
                <div className="flex items-end gap-1 h-24 w-full justify-center">
                  <div
                    className="w-3 rounded-t bg-emerald-500 transition-all"
                    style={{ height: `${Math.max(incH, income > 0 ? 6 : 2)}%` }}
                    title={`Income: ${formatCents(income, currency)}`}
                  />
                  <div
                    className="w-3 rounded-t bg-rose-500 transition-all"
                    style={{ height: `${Math.max(spdH, spending > 0 ? 6 : 2)}%` }}
                    title={`Spending: ${formatCents(spending, currency)}`}
                  />
                </div>
                <span className="text-[10px] text-slate-500">{m.slice(5)}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Goals & Debt Progress */}
      {goalAndDebt.length > 0 && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
          <h2 className="font-bold text-slate-900 text-sm">Goals & Debt Payoff</h2>
          <div className="space-y-2.5">
            {goalAndDebt.map(({ env, current, target, pct }) => (
              <div key={env.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">
                    {env.name} <span className="text-slate-400">({env.kind})</span>
                  </span>
                  <span className="font-semibold text-slate-700">
                    {formatCents(current, currency)} / {formatCents(target, currency)} ({pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full rounded-full bg-teal-600" style={{ width: `${pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
