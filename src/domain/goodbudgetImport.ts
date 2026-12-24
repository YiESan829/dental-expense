import type {
  Account,
  Book,
  Envelope,
  SyncDelta,
  Transaction,
  TransactionSplit,
  VaultState,
} from './types';
import { parseSignedCents } from './money';

export interface GoodbudgetImportResult {
  nextVault: VaultState;
  delta: SyncDelta;
  importedCount: number;
  skippedCount: number;
  createdEnvelopes: string[];
  createdAccounts: string[];
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(field.trim());
      field = '';
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= maxDay;
}

function detectSlashDateOrder(rows: string[][], dateIdx: number): 'mdy' | 'dmy' {
  for (let i = 1; i < rows.length; i++) {
    const raw = (rows[i][dateIdx] ?? '').trim();
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(raw);
    if (!m) continue;
    const p1 = Number.parseInt(m[1], 10);
    const p2 = Number.parseInt(m[2], 10);
    if (p1 > 12 && p2 <= 12) return 'dmy';
    if (p2 > 12 && p1 <= 12) return 'mdy';
  }
  return 'mdy';
}

function normalizeDate(raw: string, slashOrder: 'mdy' | 'dmy'): string | null {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) {
    const y = Number.parseInt(iso[1], 10);
    const m = Number.parseInt(iso[2], 10);
    const d = Number.parseInt(iso[3], 10);
    return isValidCalendarDate(y, m, d) ? s : null;
  }

  const ymd = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
  if (ymd) {
    const y = Number.parseInt(ymd[1], 10);
    const m = Number.parseInt(ymd[2], 10);
    const d = Number.parseInt(ymd[3], 10);
    if (!isValidCalendarDate(y, m, d)) return null;
    return `${ymd[1]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (slash) {
    const p1 = Number.parseInt(slash[1], 10);
    const p2 = Number.parseInt(slash[2], 10);
    const yearStr = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    const year = Number.parseInt(yearStr, 10);
    const month = slashOrder === 'dmy' ? p2 : p1;
    const day = slashOrder === 'dmy' ? p1 : p2;
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${yearStr}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  return null;
}

function parseGoodbudgetAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    const inner = trimmed.slice(1, -1).trim();
    const pos = parseSignedCents(inner);
    return pos === null ? null : -Math.abs(pos);
  }
  return parseSignedCents(trimmed);
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
}

function hashKey(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function isUnallocatedLabel(label: string): boolean {
  const norm = label.trim().toLowerCase();
  return (
    norm === '' ||
    norm === '(none)' ||
    norm === 'none' ||
    norm === '[unallocated]' ||
    norm === 'unallocated' ||
    norm === 'available'
  );
}

function isSplitMarker(label: string): boolean {
  const norm = label.trim().toLowerCase();
  return norm === '[split]' || norm === 'split' || label.includes('||');
}

function parseDetailsSplits(
  detailsRaw: string,
  totalAbsCents: number,
  getOrCreateEnvelope: (label: string) => string
): TransactionSplit[] | null {
  const trimmed = detailsRaw.trim();
  if (!trimmed) return null;

  // Goodbudget Details format: "Groceries:-40.00||Dining Out:-15.00" or "Groceries: 40.00 | Dining Out: 15.00"
  const parts = trimmed.split(/\|\||\||\n/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;

  const splits: TransactionSplit[] = [];
  let sum = 0;
  for (const part of parts) {
    const lastColon = part.lastIndexOf(':');
    if (lastColon <= 0) return null;
    const envName = part.slice(0, lastColon).trim();
    const amtRaw = part.slice(lastColon + 1).trim();
    const cents = parseGoodbudgetAmount(amtRaw);
    if (cents === null || cents === 0) return null;
    const abs = Math.abs(cents);
    splits.push({ envelopeId: getOrCreateEnvelope(envName), amountCents: abs });
    sum += abs;
  }

  return sum === totalAbsCents ? splits : null;
}

interface ParsedRow {
  isoDate: string;
  signedCents: number;
  envLabel: string;
  accLabel: string;
  payee: string;
  notes: string;
  details: string;
  cleared: boolean;
}

export function importGoodbudgetCsv(
  csvText: string,
  vault: VaultState,
  book: Book,
  deviceId: string,
  now = Date.now()
): GoodbudgetImportResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error('CSV file is empty or missing transaction rows.');
  }

  const header = rows[0].map((h) => h.toLowerCase());
  const findCol = (...candidates: string[]) =>
    header.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const dateIdx = findCol('date');
  const envIdx = findCol('envelope', 'category');
  const accIdx = findCol('account');
  const nameIdx = findCol('name', 'payee', 'description');
  const notesIdx = findCol('notes', 'note', 'memo');
  const detailsIdx = findCol('details');
  const amountIdx = findCol('amount');
  const statusIdx = findCol('status', 'cleared');

  if (dateIdx === -1 || amountIdx === -1) {
    throw new Error('Could not find required Date and Amount columns in this CSV.');
  }

  const slashOrder = detectSlashDateOrder(rows, dateIdx);

  const nextEnvelopes: Record<string, Envelope> = { ...vault.envelopes };
  const nextAccounts: Record<string, Account> = { ...vault.accounts };
  const nextTransactions: Record<string, Transaction> = { ...vault.transactions };

  const newEnvs: Envelope[] = [];
  const newAccs: Account[] = [];
  const newTxs: Transaction[] = [];
  const createdEnvelopes: string[] = [];
  const createdAccounts: string[] = [];

  const envByName = new Map<string, Envelope>();
  let nextSortOrder = 0;
  for (const env of Object.values(nextEnvelopes)) {
    if (!env.deleted && env.book === book) {
      envByName.set(env.name.trim().toLowerCase(), env);
      nextSortOrder = Math.max(nextSortOrder, env.sortOrder + 1);
    }
  }

  const accByName = new Map<string, Account>();
  let defaultAccountId: string | undefined;
  for (const acc of Object.values(nextAccounts)) {
    if (!acc.deleted && acc.book === book) {
      accByName.set(acc.name.trim().toLowerCase(), acc);
      if (!defaultAccountId) defaultAccountId = acc.id;
    }
  }

  const getOrCreateEnvelope = (label: string): string => {
    if (isUnallocatedLabel(label) || isSplitMarker(label)) return 'unallocated';
    const key = label.trim().toLowerCase();
    const existing = envByName.get(key);
    if (existing) return existing.id;

    // Always append hashKey(key) to prevent prefix/punctuation slug collisions
    const id = `env-gb-${book}-${slug(label)}-${hashKey(key)}`;
    const created: Envelope = {
      id,
      updatedAt: now,
      deviceId,
      deleted: false,
      book,
      name: label.trim(),
      kind: 'regular',
      budgetCents: 0,
      period: 'monthly',
      sortOrder: nextSortOrder++,
    };
    nextEnvelopes[id] = created;
    envByName.set(key, created);
    newEnvs.push(created);
    createdEnvelopes.push(created.name);
    return id;
  };

  const getOrCreateAccount = (label: string): string | undefined => {
    const trimmed = label.trim();
    if (!trimmed || trimmed.toLowerCase() === '(none)' || trimmed.toLowerCase() === 'none') {
      return undefined;
    }
    const key = trimmed.toLowerCase();
    const existing = accByName.get(key);
    if (existing) return existing.id;

    const isCredit = /(card|visa|mastercard|amex|discover|credit)/i.test(trimmed);
    const id = `acc-gb-${book}-${slug(trimmed)}-${hashKey(key)}`;
    const created: Account = {
      id,
      updatedAt: now,
      deviceId,
      deleted: false,
      book,
      name: trimmed,
      type: isCredit ? 'credit' : 'checking',
      openingBalanceCents: 0,
    };
    nextAccounts[id] = created;
    accByName.set(key, created);
    if (!defaultAccountId) defaultAccountId = id;
    newAccs.push(created);
    createdAccounts.push(created.name);
    return id;
  };

  // First pass: parse valid rows
  const parsed: ParsedRow[] = [];
  let skippedCount = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const isoDate = normalizeDate(r[dateIdx] ?? '', slashOrder);
    const signedCents = parseGoodbudgetAmount(r[amountIdx] ?? '');
    if (!isoDate || signedCents === null || signedCents === 0) {
      skippedCount += 1;
      continue;
    }
    const statusRaw = statusIdx >= 0 ? (r[statusIdx] ?? '').toLowerCase() : '';
    parsed.push({
      isoDate,
      signedCents,
      envLabel: envIdx >= 0 ? (r[envIdx] ?? '') : '',
      accLabel: accIdx >= 0 ? (r[accIdx] ?? '') : '',
      payee: (nameIdx >= 0 ? r[nameIdx] : '') || 'Goodbudget Import',
      notes: notesIdx >= 0 ? (r[notesIdx] ?? '') : '',
      details: detailsIdx >= 0 ? (r[detailsIdx] ?? '') : '',
      cleared:
        statusRaw === 'cleared' ||
        statusRaw === 'reconciled' ||
        statusRaw === 'yes' ||
        statusRaw === 'c' ||
        statusRaw === 'r',
    });
  }

  // Track per-fingerprint occurrence counts (order-independent of prepended rows!)
  const seenOccurrences = new Map<string, number>();
  const makeStableTxId = (fingerprint: string): string => {
    const count = (seenOccurrences.get(fingerprint) ?? 0) + 1;
    seenOccurrences.set(fingerprint, count);
    return `gb-${book}-${hashKey(`${fingerprint}|#${count}`)}`;
  };

  const consumed = new Set<number>();
  let importedCount = 0;

  const pushTx = (tx: Transaction) => {
    if (nextTransactions[tx.id]) {
      skippedCount += 1;
      return;
    }
    nextTransactions[tx.id] = tx;
    newTxs.push(tx);
    importedCount += 1;
  };

  for (let i = 0; i < parsed.length; i++) {
    if (consumed.has(i)) continue;
    const cur = parsed[i];
    const absCents = Math.abs(cur.signedCents);
    const hasAccount = !isUnallocatedLabel(cur.accLabel);
    const hasEnvelope = !isUnallocatedLabel(cur.envLabel) && !isSplitMarker(cur.envLabel);

    // 1. Pair Envelope Transfer rows (no account, opposite amounts on same date)
    if (!hasAccount && (hasEnvelope || /envelope transfer/i.test(cur.payee))) {
      const partnerIdx = parsed.findIndex(
        (other, j) =>
          j > i &&
          !consumed.has(j) &&
          other.isoDate === cur.isoDate &&
          other.signedCents === -cur.signedCents &&
          isUnallocatedLabel(other.accLabel) &&
          other.envLabel.trim().toLowerCase() !== cur.envLabel.trim().toLowerCase() &&
          (/envelope transfer/i.test(cur.payee) || /envelope transfer/i.test(other.payee))
      );

      if (partnerIdx !== -1) {
        consumed.add(i);
        consumed.add(partnerIdx);
        const partner = parsed[partnerIdx];
        const fromRow = cur.signedCents < 0 ? cur : partner;
        const toRow = cur.signedCents > 0 ? cur : partner;
        const fromEnvId = getOrCreateEnvelope(fromRow.envLabel);
        const toEnvId = getOrCreateEnvelope(toRow.envLabel);
        const fp = `env_xfer|${cur.isoDate}|${absCents}|${fromEnvId}|${toEnvId}|${cur.notes}`;
        pushTx({
          id: makeStableTxId(fp),
          updatedAt: now,
          deviceId,
          deleted: false,
          book,
          kind: 'envelope_transfer',
          date: cur.isoDate,
          payee: cur.payee || 'Envelope Transfer',
          amountCents: absCents,
          fromEnvelopeId: fromEnvId,
          toEnvelopeId: toEnvId,
          splits: [],
          notes: cur.notes,
          cleared: cur.cleared && partner.cleared,
        });
        continue;
      }
    }

    // 2. Pair Account Transfer rows (no envelope, opposite amounts across two accounts on same date)
    if (!hasEnvelope && !isSplitMarker(cur.envLabel) && hasAccount) {
      const partnerIdx = parsed.findIndex(
        (other, j) =>
          j > i &&
          !consumed.has(j) &&
          other.isoDate === cur.isoDate &&
          other.signedCents === -cur.signedCents &&
          isUnallocatedLabel(other.envLabel) &&
          !isUnallocatedLabel(other.accLabel) &&
          other.accLabel.trim().toLowerCase() !== cur.accLabel.trim().toLowerCase() &&
          (/transfer|payment/i.test(cur.payee) || /transfer|payment/i.test(other.payee))
      );

      if (partnerIdx !== -1) {
        consumed.add(i);
        consumed.add(partnerIdx);
        const partner = parsed[partnerIdx];
        const fromRow = cur.signedCents < 0 ? cur : partner;
        const toRow = cur.signedCents > 0 ? cur : partner;
        const fromAccId = getOrCreateAccount(fromRow.accLabel);
        const toAccId = getOrCreateAccount(toRow.accLabel);
        if (fromAccId && toAccId && fromAccId !== toAccId) {
          const fp = `acc_xfer|${cur.isoDate}|${absCents}|${fromAccId}|${toAccId}|${cur.notes}`;
          pushTx({
            id: makeStableTxId(fp),
            updatedAt: now,
            deviceId,
            deleted: false,
            book,
            kind: 'account_transfer',
            date: cur.isoDate,
            payee: cur.payee || 'Account Transfer',
            amountCents: absCents,
            accountId: fromAccId,
            toAccountId: toAccId,
            splits: [],
            notes: cur.notes,
            cleared: cur.cleared && partner.cleared,
          });
          continue;
        }
      }
    }

    // 3. Regular Expense / Income / Fill / Split transaction
    consumed.add(i);
    const accId = getOrCreateAccount(cur.accLabel);
    const parsedSplits =
      (isSplitMarker(cur.envLabel) || cur.details.includes('||'))
        ? parseDetailsSplits(cur.details || cur.envLabel, absCents, getOrCreateEnvelope)
        : null;

    const envId = parsedSplits ? parsedSplits[0].envelopeId : getOrCreateEnvelope(cur.envLabel);
    const splits: TransactionSplit[] = parsedSplits ?? [{ envelopeId: envId, amountCents: absCents }];

    const isFill =
      cur.signedCents > 0 &&
      envId !== 'unallocated' &&
      (!accId || /fill/i.test(cur.payee));

    const kind: Transaction['kind'] =
      cur.signedCents < 0 ? 'expense' : isFill ? 'fill' : 'income';

    const fp = `${kind}|${cur.isoDate}|${cur.signedCents}|${cur.payee}|${cur.envLabel}|${cur.accLabel}|${cur.details}|${cur.notes}`;
    pushTx({
      id: makeStableTxId(fp),
      updatedAt: now,
      deviceId,
      deleted: false,
      book,
      kind,
      date: cur.isoDate,
      payee: cur.payee,
      amountCents: absCents,
      accountId: kind === 'fill' ? undefined : accId ?? defaultAccountId,
      splits,
      notes: cur.notes,
      cleared: cur.cleared,
    });
  }

  return {
    nextVault: {
      ...vault,
      envelopes: nextEnvelopes,
      accounts: nextAccounts,
      transactions: nextTransactions,
    },
    delta: {
      envelopes: newEnvs,
      accounts: newAccs,
      transactions: newTxs,
      scheduledItems: [],
    },
    importedCount,
    skippedCount,
    createdEnvelopes,
    createdAccounts,
  };
}
