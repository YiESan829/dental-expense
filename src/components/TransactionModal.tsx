import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Split } from 'lucide-react';
import type { Transaction, TransactionKind } from '../domain/types';
import { todayIso } from '../domain/date';
import { centsToInput, formatCents, parseCents } from '../domain/money';
import { useBudgetStore } from '../store/useBudgetStore';

interface TransactionModalProps {
  initial?: Transaction | null;
  onClose: () => void;
}

export function TransactionModal({ initial, onClose }: TransactionModalProps) {
  const { vault, activeBook, saveTransaction, deleteTransaction } = useBudgetStore();
  const book = initial?.book ?? activeBook;
  const currency = vault?.settings.currency ?? 'USD';

  const envelopes = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.envelopes)
      .filter((e) => !e.deleted && !e.archived && e.book === book)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [vault, book]);

  const accounts = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.accounts).filter((a) => !a.deleted && !a.archived && a.book === book);
  }, [vault, book]);

  const debtEnvelopes = envelopes.filter((e) => e.kind === 'debt');

  const [kind, setKind] = useState<TransactionKind>(initial?.kind ?? 'expense');
  const [amountStr, setAmountStr] = useState(initial ? centsToInput(initial.amountCents) : '');
  const [payee, setPayee] = useState(initial?.payee ?? '');
  const [date, setDate] = useState(initial?.date ?? todayIso());
  const [accountId, setAccountId] = useState(initial?.accountId ?? accounts[0]?.id ?? '');
  const [toAccountId, setToAccountId] = useState(
    initial?.toAccountId ?? accounts[1]?.id ?? accounts[0]?.id ?? ''
  );
  const [fromEnvelopeId, setFromEnvelopeId] = useState<string>(
    initial?.fromEnvelopeId ?? 'unallocated'
  );
  const [toEnvelopeId, setToEnvelopeId] = useState<string>(
    initial?.toEnvelopeId ?? envelopes[0]?.id ?? 'unallocated'
  );

  const [isSplit, setIsSplit] = useState((initial?.splits.length ?? 0) > 1);
  const [singleEnvelopeId, setSingleEnvelopeId] = useState<string>(
    initial?.splits[0]?.envelopeId ??
      (kind === 'income' ? 'unallocated' : envelopes[0]?.id ?? 'unallocated')
  );
  const [splitLines, setSplitLines] = useState<Array<{ envelopeId: string; amountStr: string }>>(
    initial && initial.splits.length > 1
      ? initial.splits.map((s) => ({ envelopeId: s.envelopeId, amountStr: centsToInput(s.amountCents) }))
      : [
          { envelopeId: envelopes[0]?.id ?? 'unallocated', amountStr: '' },
          { envelopeId: envelopes[1]?.id ?? envelopes[0]?.id ?? 'unallocated', amountStr: '' },
        ]
  );

  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [cleared, setCleared] = useState(initial?.cleared ?? false);
  const [error, setError] = useState<string | null>(null);

  const totalCents = parseCents(amountStr) ?? 0;
  const splitSumCents = splitLines.reduce((sum, l) => sum + (parseCents(l.amountStr) ?? 0), 0);
  const splitDiffCents = totalCents - splitSumCents;

  const handleKindChange = (nextKind: TransactionKind) => {
    setKind(nextKind);
    setError(null);
    if (nextKind === 'income') {
      setSingleEnvelopeId('unallocated');
    } else if (nextKind === 'debt_payment') {
      setIsSplit(false);
      const firstDebt = debtEnvelopes[0];
      if (firstDebt) {
        setSingleEnvelopeId(firstDebt.id);
        if (firstDebt.linkedAccountId) setToAccountId(firstDebt.linkedAccountId);
      }
    } else if (nextKind === 'expense') {
      if (singleEnvelopeId === 'unallocated' && envelopes[0]) {
        setSingleEnvelopeId(envelopes[0].id);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseCents(amountStr);
    if (parsedAmount === null || parsedAmount <= 0) {
      setError('Enter a valid amount greater than $0.00.');
      return;
    }

    let splits: Array<{ envelopeId: string | 'unallocated'; amountCents: number }> = [];
    if (kind === 'expense' || kind === 'income' || kind === 'debt_payment' || kind === 'fill') {
      if (isSplit && kind !== 'debt_payment') {
        splits = splitLines.map((l) => ({
          envelopeId: l.envelopeId as string | 'unallocated',
          amountCents: parseCents(l.amountStr) ?? 0,
        }));
      } else {
        splits = [{ envelopeId: singleEnvelopeId as string | 'unallocated', amountCents: parsedAmount }];
      }
    }

    const debtEnv =
      kind === 'debt_payment' ? envelopes.find((env) => env.id === singleEnvelopeId) : undefined;

    const res = await saveTransaction({
      id: initial?.id,
      book,
      kind,
      date,
      payee:
        payee.trim() ||
        (kind === 'envelope_transfer'
          ? 'Envelope Transfer'
          : kind === 'account_transfer'
            ? 'Account Transfer'
            : kind === 'fill'
              ? 'Envelope Fill'
              : 'Transaction'),
      amountCents: parsedAmount,
      accountId: kind === 'envelope_transfer' || kind === 'fill' ? undefined : accountId,
      toAccountId:
        kind === 'account_transfer'
          ? toAccountId
          : kind === 'debt_payment'
            ? debtEnv?.linkedAccountId || undefined
            : undefined,
      fromEnvelopeId: kind === 'envelope_transfer' ? fromEnvelopeId : undefined,
      toEnvelopeId: kind === 'envelope_transfer' ? toEnvelopeId : undefined,
      splits,
      notes: notes.trim(),
      cleared,
      isReconciliationAdjustment: initial?.isReconciliationAdjustment,
      scheduledSourceKey: initial?.scheduledSourceKey,
    });

    if (res.error) {
      setError(res.error);
      return;
    }
    onClose();
  };

  const kindOptions: Array<{ id: TransactionKind; label: string }> =
    initial?.kind === 'fill'
      ? [{ id: 'fill', label: 'Envelope Fill' }]
      : [
          { id: 'expense', label: 'Expense' },
          { id: 'income', label: 'Income' },
          { id: 'envelope_transfer', label: 'Env Transfer' },
          { id: 'account_transfer', label: 'Acct Transfer' },
          ...(debtEnvelopes.length > 0 ? [{ id: 'debt_payment' as const, label: 'Debt Pay' }] : []),
        ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-2">
      <div className="bg-white rounded-2xl w-full max-w-md max-h-[92vh] overflow-y-auto p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">
            {initial ? 'Edit Transaction' : `New ${book === 'dental' ? 'Dental' : 'Household'} Transaction`}
          </h3>
          <button type="button" onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800">
            Cancel
          </button>
        </div>

        {/* Kind selector pills */}
        <div className="flex flex-wrap gap-1.5">
          {kindOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleKindChange(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                kind === opt.id
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="tx-amount" className="block text-xs font-semibold text-slate-600 mb-1">
                Amount
              </label>
              <input
                id="tx-amount"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
              />
            </div>
            <div>
              <label htmlFor="tx-date" className="block text-xs font-semibold text-slate-600 mb-1">
                Date
              </label>
              <input
                id="tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="tx-payee" className="block text-xs font-semibold text-slate-600 mb-1">
              Payee / Description
            </label>
            <input
              id="tx-payee"
              value={payee}
              onChange={(e) => setPayee(e.target.value)}
              placeholder={book === 'dental' ? 'e.g. Bright Dental Clinic' : 'e.g. Trader Joe’s'}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {/* Accounts */}
          {kind !== 'envelope_transfer' && kind !== 'fill' && (
            <div className="grid grid-cols-1 gap-2">
              <div>
                <label htmlFor="tx-account" className="block text-xs font-semibold text-slate-600 mb-1">
                  {kind === 'account_transfer' ? 'From Account' : 'Account'}
                </label>
                <select
                  id="tx-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              {kind === 'account_transfer' && (
                <div>
                  <label htmlFor="tx-to-account" className="block text-xs font-semibold text-slate-600 mb-1">
                    To Account
                  </label>
                  <select
                    id="tx-to-account"
                    value={toAccountId}
                    onChange={(e) => setToAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Envelopes / Splits */}
          {(kind === 'expense' || kind === 'income' || kind === 'debt_payment' || kind === 'fill') && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="tx-envelope" className="block text-xs font-semibold text-slate-600">
                  {kind === 'debt_payment' ? 'Debt Envelope' : 'Envelope'}
                </label>
                {kind !== 'debt_payment' && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsSplit((prev) => {
                        if (!prev) {
                          setSplitLines([
                            { envelopeId: singleEnvelopeId, amountStr },
                            {
                              envelopeId:
                                envelopes.find((env) => env.id !== singleEnvelopeId)?.id ??
                                singleEnvelopeId,
                              amountStr: '',
                            },
                          ]);
                        }
                        return !prev;
                      });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
                  >
                    <Split className="h-3.5 w-3.5" />
                    <span>{isSplit ? 'Single Envelope' : 'Split Transaction'}</span>
                  </button>
                )}
              </div>

              {!isSplit ? (
                <select
                  id="tx-envelope"
                  value={singleEnvelopeId}
                  onChange={(e) => setSingleEnvelopeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {kind !== 'debt_payment' && <option value="unallocated">Unallocated</option>}
                  {(kind === 'debt_payment' ? debtEnvelopes : envelopes).map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="space-y-2 rounded-xl bg-slate-50 p-3 border border-slate-200">
                  {splitLines.map((line, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <select
                        aria-label={`Split envelope ${idx + 1}`}
                        value={line.envelopeId}
                        onChange={(e) =>
                          setSplitLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, envelopeId: e.target.value } : l))
                          )
                        }
                        className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white"
                      >
                        <option value="unallocated">Unallocated</option>
                        {envelopes.map((env) => (
                          <option key={env.id} value={env.id}>
                            {env.name}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={`Split amount ${idx + 1}`}
                        inputMode="decimal"
                        value={line.amountStr}
                        onChange={(e) =>
                          setSplitLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, amountStr: e.target.value } : l))
                          )
                        }
                        placeholder="0.00"
                        className="w-24 rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-right"
                      />
                      {splitLines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setSplitLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setSplitLines((prev) => [
                          ...prev,
                          { envelopeId: envelopes[0]?.id ?? 'unallocated', amountStr: '' },
                        ])
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Split
                    </button>
                    <span
                      className={`text-xs font-semibold ${
                        splitDiffCents === 0 ? 'text-emerald-600' : 'text-amber-600'
                      }`}
                    >
                      {splitDiffCents === 0
                        ? 'Balanced'
                        : `Remaining: ${formatCents(splitDiffCents, currency)}`}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Envelope transfer */}
          {kind === 'envelope_transfer' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="tx-from-env" className="block text-xs font-semibold text-slate-600 mb-1">
                  From Envelope
                </label>
                <select
                  id="tx-from-env"
                  value={fromEnvelopeId}
                  onChange={(e) => setFromEnvelopeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="unallocated">Unallocated</option>
                  {envelopes.map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="tx-to-env" className="block text-xs font-semibold text-slate-600 mb-1">
                  To Envelope
                </label>
                <select
                  id="tx-to-env"
                  value={toEnvelopeId}
                  onChange={(e) => setToEnvelopeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="unallocated">Unallocated</option>
                  {envelopes.map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="tx-notes" className="block text-xs font-semibold text-slate-600 mb-1">
              Notes
            </label>
            <input
              id="tx-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note or receipt #"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={cleared}
              onChange={(e) => setCleared(e.target.checked)}
              className="rounded border-slate-300 text-teal-600"
            />
            Cleared / Reconciled
          </label>

          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}

          <div className="flex items-center justify-between pt-2">
            {initial ? (
              <button
                type="button"
                onClick={async () => {
                  await deleteTransaction(initial.id);
                  onClose();
                }}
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
              Save Transaction
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
