import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  QrCode,
  Copy,
  Share2,
  Upload,
  RefreshCw,
  CalendarClock,
  Plus,
  Trash2,
  Download,
  LogOut,
  Check,
} from 'lucide-react';
import type { RecurrenceFrequency } from '../domain/types';
import { decodePairingCode, encodePairingCode } from '../sync/crypto';
import { Capacitor } from '@capacitor/core';
import { todayIso } from '../domain/date';
import { formatCents, parseCents } from '../domain/money';
import { exportOrShareTextFile } from '../utils/fileExport';
import {
  APP_VERSION,
  applyAppUpdate,
  checkForAppUpdate,
  type UpdateCheckResult,
} from '../utils/updater';
import { useBudgetStore } from '../store/useBudgetStore';

export function SyncMoreView() {
  const {
    vault,
    activeBook,
    syncStatus,
    syncError,
    peerCount,
    lastSyncedAt,
    syncCredentials,
    createHouseholdRoom,
    joinHouseholdRoom,
    leaveHouseholdRoom,
    triggerSyncNow,
    exportSyncSnapshot,
    importSyncSnapshot,
    exportJsonBackup,
    restoreJsonBackup,
    importGoodbudgetCsvFile,
    saveScheduledItem,
    deleteScheduledItem,
    postDueScheduledNow,
    updateCurrency,
  } = useBudgetStore();

  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [schedModalOpen, setSchedModalOpen] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);

  const syncFileInputRef = useRef<HTMLInputElement>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);
  const goodbudgetFileInputRef = useRef<HTMLInputElement>(null);

  const currency = vault?.settings.currency ?? 'USD';
  const pairingCode = syncCredentials ? encodePairingCode(syncCredentials) : null;

  useEffect(() => {
    let active = true;
    if (!pairingCode) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(pairingCode, { width: 220, margin: 1 })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [pairingCode]);

  const scheduledItems = useMemo(() => {
    if (!vault) return [];
    return Object.values(vault.scheduledItems)
      .filter((s) => !s.deleted && s.book === activeBook)
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  }, [vault, activeBook]);

  const handleCopyCode = async () => {
    if (!pairingCode) return;
    try {
      await navigator.clipboard.writeText(pairingCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice('Copy the pairing code above manually.');
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const decoded = decodePairingCode(joinCode);
    if (!decoded) {
      setError('Invalid pairing code. Expected format: BUDGET1:ROOM:PASSPHRASE');
      return;
    }
    await joinHouseholdRoom(decoded);
    setJoinCode('');
    setNotice('Joined household room! Live P2P sync will connect when the other phone is open.');
  };

  const handleShareSyncFile = async () => {
    setError(null);
    setNotice(null);
    try {
      const json = await exportSyncSnapshot();
      const filename = `budget-sync-${todayIso()}.sync.json`;
      const outcome = await exportOrShareTextFile({
        filename,
        content: json,
        mimeType: 'application/json',
        shareTitle: 'Budget Sync Snapshot',
        shareText: 'Encrypted household & dental budget sync file',
        preferShare: true,
      });
      if (outcome === 'shared') {
        setNotice('Encrypted sync file shared.');
      } else if (outcome === 'downloaded') {
        setNotice('Encrypted sync file downloaded. Send it via AirDrop, Messages, or Drive.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export sync file.');
    }
  };

  const handleImportSyncFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    try {
      const text = await file.text();
      await importSyncSnapshot(text, importPassphrase.trim() || undefined);
      setNotice('Encrypted sync file merged cleanly into both Household & Dental books!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import sync file.');
    }
  };

  const handleExportBackup = async () => {
    setError(null);
    setNotice(null);
    try {
      const json = exportJsonBackup();
      const outcome = await exportOrShareTextFile({
        filename: `dental-household-backup-${todayIso()}.json`,
        content: json,
        mimeType: 'application/json',
        shareTitle: 'Dental & Household Budget Backup',
      });
      if (outcome === 'shared') {
        setNotice('Plain JSON backup shared.');
      } else if (outcome === 'downloaded') {
        setNotice('Plain JSON backup downloaded.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export backup.');
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    try {
      const text = await file.text();
      await restoreJsonBackup(text);
      setNotice('Backup restored as a fresh vault (unpaired from old room). Re-pair Phone B if needed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore backup.');
    }
  };

  const handleImportGoodbudgetCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setNotice(null);
    try {
      const text = await file.text();
      const res = await importGoodbudgetCsvFile(text, activeBook);
      const extras = [
        res.createdEnvelopes.length > 0 ? `${res.createdEnvelopes.length} new envelope(s)` : null,
        res.createdAccounts.length > 0 ? `${res.createdAccounts.length} new account(s)` : null,
      ]
        .filter(Boolean)
        .join(', ');
      setNotice(
        `Imported ${res.importedCount} Goodbudget transaction(s) into ${activeBook}${extras ? ` (${extras})` : ''}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import Goodbudget CSV.');
    }
  };

  return (
    <div className="space-y-4">
      {notice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2.5 text-xs font-medium">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-3.5 py-2.5 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Multi-Phone Encrypted P2P Sync */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
              <QrCode className="h-4 w-4 text-teal-700" />
              <span>Phone-to-Phone Sync (Zero Hosting)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Status: <span className="font-semibold capitalize">{syncStatus}</span>
              {peerCount > 0 ? ` · ${peerCount} device connected` : ''}
              {lastSyncedAt ? ` · Last synced ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''}
            </p>
            {syncError && <p className="text-xs text-amber-600 mt-0.5">{syncError}</p>}
          </div>
          {syncCredentials && (
            <button
              type="button"
              onClick={() => void triggerSyncNow()}
              className="inline-flex items-center gap-1 rounded-lg bg-teal-50 text-teal-700 hover:bg-teal-100 px-2.5 py-1.5 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Sync</span>
            </button>
          )}
        </div>

        {!syncCredentials ? (
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={() => void createHouseholdRoom()}
              className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm py-2.5"
            >
              Create Household Pairing
            </button>

            <form onSubmit={handleJoin} className="space-y-2 pt-2 border-t border-slate-100">
              <label htmlFor="join-code" className="block text-xs font-semibold text-slate-600">
                Or Join Existing Phone (Paste Pairing Code)
              </label>
              <div className="flex gap-2">
                <input
                  id="join-code"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="BUDGET1:XXXX-XXXX:YYYY-YYYY"
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold px-4"
                >
                  Join
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col items-center bg-slate-50 rounded-xl p-3 border border-slate-200 gap-2">
              {qrDataUrl && (
                <img src={qrDataUrl} alt="Household pairing QR code" className="w-44 h-44 rounded-lg" />
              )}
              <code className="text-[11px] font-mono bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 break-all text-center">
                {pairingCode}
              </code>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void leaveHouseholdRoom()}
                  className="inline-flex items-center gap-1 rounded-lg bg-white border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Unpair</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Offline One-Tap Encrypted Sync File Fallback */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="text-xs font-semibold text-slate-700">Offline Sync Fallback (AirDrop / Messages / File)</div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleShareSyncFile()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-50 text-teal-800 hover:bg-teal-100 font-semibold text-xs py-2.5 px-3"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share Encrypted Sync File</span>
            </button>
            <button
              type="button"
              onClick={() => syncFileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 text-slate-800 hover:bg-slate-200 font-semibold text-xs py-2.5 px-3"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import Sync File</span>
            </button>
          </div>
          {!syncCredentials && (
            <input
              value={importPassphrase}
              onChange={(e) => setImportPassphrase(e.target.value)}
              placeholder="Passphrase (only needed if importing before pairing)"
              className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            />
          )}
          <input
            ref={syncFileInputRef}
            type="file"
            accept=".json,.sync.json"
            onChange={(e) => void handleImportSyncFile(e)}
            className="hidden"
          />
        </div>
      </section>

      {/* Scheduled / Recurring Transactions */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
            <CalendarClock className="h-4 w-4 text-teal-700" />
            <span>Scheduled Transactions ({activeBook})</span>
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const count = await postDueScheduledNow();
                setNotice(count > 0 ? `Posted ${count} due scheduled item(s).` : 'No scheduled items due today.');
              }}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              Post Due
            </button>
            <button
              type="button"
              onClick={() => setSchedModalOpen(true)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
          </div>
        </div>

        {scheduledItems.length === 0 ? (
          <p className="text-xs text-slate-400">No recurring bills or fills scheduled for {activeBook}.</p>
        ) : (
          <div className="space-y-2">
            {scheduledItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-800">{item.name}</div>
                  <div className="text-slate-500">
                    {formatCents(item.amountCents, currency)} · {item.frequency} · Next: {item.nextDueDate}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteScheduledItem(item.id)}
                  aria-label={`Delete ${item.name}`}
                  className="text-slate-400 hover:text-rose-600 p-1"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Import from Goodbudget CSV */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5">
        <h2 className="font-bold text-slate-900 text-sm">Import from Goodbudget (CSV)</h2>
        <p className="text-xs text-slate-500">
          In Goodbudget Web, click <strong>Transactions → Export CSV</strong> (<code>history.csv</code>), then upload it here to import into your active{' '}
          <strong className="capitalize">{activeBook}</strong> tab. Missing envelopes and accounts are created automatically.
        </p>
        <button
          type="button"
          onClick={() => goodbudgetFileInputRef.current?.click()}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs py-2.5 px-3"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Import Goodbudget CSV into {activeBook === 'dental' ? 'Dental' : 'Household'}</span>
        </button>
        <input
          ref={goodbudgetFileInputRef}
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => void handleImportGoodbudgetCsv(e)}
          className="hidden"
        />
      </section>

      {/* Currency & JSON Backup/Restore */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <h2 className="font-bold text-slate-900 text-sm">Settings & Backup</h2>

        <div className="flex items-center justify-between">
          <label htmlFor="currency-select" className="text-xs font-semibold text-slate-600">
            Display Currency
          </label>
          <select
            id="currency-select"
            value={currency}
            onChange={(e) => void updateCurrency(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
          >
            <option value="USD">USD ($)</option>
            <option value="CAD">CAD ($)</option>
            <option value="EUR">EUR (€)</option>
            <option value="GBP">GBP (£)</option>
            <option value="AUD">AUD ($)</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs py-2.5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON Backup</span>
          </button>
          <button
            type="button"
            onClick={() => backupFileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 font-semibold text-xs py-2.5"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Restore JSON Backup</span>
          </button>
          <input
            ref={backupFileInputRef}
            type="file"
            accept=".json"
            onChange={(e) => void handleRestoreBackup(e)}
            className="hidden"
          />
        </div>
        <p className="text-[11px] text-slate-400">
          Note: Restoring a plain JSON backup resets this device as a fresh vault and unpairs from any previous room so older data is not overwritten on sync.
        </p>
      </section>

      {/* In-App Updater */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-slate-900 text-sm">App Updates</h2>
            <p className="text-xs text-slate-500">
              Installed: <span className="font-semibold">v{APP_VERSION}</span> ·{' '}
              {Capacitor.isNativePlatform() ? 'Android APK' : 'Web PWA'}
            </p>
          </div>
          <button
            type="button"
            disabled={updateChecking}
            onClick={async () => {
              setUpdateChecking(true);
              const res = await checkForAppUpdate();
              setUpdateResult(res);
              setUpdateChecking(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 font-semibold text-xs px-3 py-2"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${updateChecking ? 'animate-spin' : ''}`} />
            <span>{updateChecking ? 'Checking...' : 'Check for Updates'}</span>
          </button>
        </div>

        {updateResult && updateResult.status === 'up-to-date' && (
          <p className="text-xs text-emerald-700 font-medium">
            You are up to date (v{updateResult.latestVersion}).
          </p>
        )}
        {updateResult && updateResult.status === 'offline' && (
          <p className="text-xs text-slate-500">Device is offline — connect to check for updates.</p>
        )}
        {updateResult && updateResult.status === 'error' && (
          <p className="text-xs text-amber-700">{updateResult.error}</p>
        )}
        {updateResult && updateResult.status === 'update-available' && (
          <div className="rounded-xl bg-teal-50 border border-teal-200 p-3 space-y-2">
            <div className="text-xs font-semibold text-teal-900">
              New version v{updateResult.latestVersion} is ready!
            </div>
            {updateResult.releaseNotes && (
              <p className="text-xs text-teal-800 whitespace-pre-line line-clamp-4">
                {updateResult.releaseNotes}
              </p>
            )}
            <button
              type="button"
              onClick={() => void applyAppUpdate(updateResult)}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs py-2.5"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {Capacitor.isNativePlatform() ? 'Download & Install Update APK' : 'Reload to Update'}
              </span>
            </button>
          </div>
        )}
      </section>

      {schedModalOpen && vault && (
        <ScheduledModal
          book={activeBook}
          envelopes={Object.values(vault.envelopes).filter((e) => !e.deleted && e.book === activeBook)}
          accounts={Object.values(vault.accounts).filter((a) => !a.deleted && a.book === activeBook)}
          onSave={async (input) => {
            await saveScheduledItem(input);
            setSchedModalOpen(false);
          }}
          onClose={() => setSchedModalOpen(false)}
        />
      )}
    </div>
  );
}

function ScheduledModal({
  book,
  envelopes,
  accounts,
  onSave,
  onClose,
}: {
  book: 'household' | 'dental';
  envelopes: Array<{ id: string; name: string }>;
  accounts: Array<{ id: string; name: string }>;
  onSave: (input: {
    book: 'household' | 'dental';
    name: string;
    kind: 'expense' | 'income' | 'fill' | 'debt_payment';
    amountCents: number;
    payee: string;
    accountId?: string;
    splits: Array<{ envelopeId: string | 'unallocated'; amountCents: number }>;
    notes: string;
    frequency: RecurrenceFrequency;
    nextDueDate: string;
    active: boolean;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'expense' | 'income' | 'fill'>('expense');
  const [amountStr, setAmountStr] = useState('');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('monthly');
  const [nextDueDate, setNextDueDate] = useState(() => todayIso());
  const [envelopeId, setEnvelopeId] = useState(envelopes[0]?.id ?? 'unallocated');
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseCents(amountStr);
    if (!name.trim() || amountCents === null || amountCents <= 0) {
      setError('Enter a name and valid amount.');
      return;
    }
    if (kind !== 'fill' && !accountId) {
      setError('Create an account in this tab before scheduling an expense or income.');
      return;
    }
    await onSave({
      book,
      name: name.trim(),
      kind,
      amountCents,
      payee: name.trim(),
      accountId: kind === 'fill' ? undefined : accountId,
      splits: [{ envelopeId: kind === 'income' ? 'unallocated' : envelopeId, amountCents }],
      notes: 'Scheduled auto-post',
      frequency,
      nextDueDate,
      active: true,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-2">
      <div className="bg-white rounded-2xl w-full max-w-md p-5 shadow-xl space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base">New Scheduled Item</h3>
          <button type="button" onClick={onClose} className="text-sm text-slate-500">
            Cancel
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Monthly Dental Insurance or Rent"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as 'expense' | 'income' | 'fill')}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="fill">Envelope Fill</option>
            </select>
            <input
              inputMode="decimal"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="Amount (0.00)"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as RecurrenceFrequency)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="weekly">Weekly</option>
              <option value="biweekly">Biweekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
            <input
              type="date"
              value={nextDueDate}
              onChange={(e) => setNextDueDate(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {kind !== 'income' && (
            <select
              value={envelopeId}
              onChange={(e) => setEnvelopeId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {envelopes.map((env) => (
                <option key={env.id} value={env.id}>
                  {env.name}
                </option>
              ))}
            </select>
          )}
          {kind !== 'fill' && accounts.length > 0 && (
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          )}
          {error && <p className="text-xs text-rose-600">{error}</p>}
          <button
            type="submit"
            className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm py-2.5"
          >
            Save Scheduled Item
          </button>
        </form>
      </div>
    </div>
  );
}
