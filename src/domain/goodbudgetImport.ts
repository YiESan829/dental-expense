import type { Account, Book, Envelope, SyncDelta, Transaction, VaultState } from './types';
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

function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // YYYY/MM/DD
  const ymd = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }

  // MM/DD/YYYY or M/D/YYYY (Goodbudget default)
  const mdy = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (mdy) {
    const year = mdy[3].length === 2 ? `20${mdy[3]}` : mdy[3];
    return `${year}-${mdy[1].padStart(2, '0')}-${mdy[2].padStart(2, '0')}`;
  }

  return null;
}

function parseGoodbudgetAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Handle accounting parentheses like ($45.00) -> -45.00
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
    .slice(0, 32);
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
  const notesIdx = findCol('notes', 'note', 'memo', 'details');
  const amountIdx = findCol('amount');
  const statusIdx = findCol('status', 'cleared');

  if (dateIdx === -1 || amountIdx === -1) {
    throw new Error('Could not find required Date and Amount columns in this CSV.');
  }

  const nextEnvelopes: Record<string, Envelope> = { ...vault.envelopes };
  const nextAccounts: Record<string, Account> = { ...vault.accounts };
  const nextTransactions: Record<string, Transaction> = { ...vault.transactions };

  const newEnvs: Envelope[] = [];
  const newAccs: Account[] = [];
  const newTxs: Transaction[] = [];
  const createdEnvelopes: string[] = [];
  const createdAccounts: string[] = [];

  // Build case-insensitive lookup maps for the target book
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
    if (isUnallocatedLabel(label)) return 'unallocated';
    const key = label.trim().toLowerCase();
    const existing = envByName.get(key);
    if (existing) return existing.id;

    const id = `env-gb-${book}-${slug(label) || hashKey(label)}`;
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
    const id = `acc-gb-${book}-${slug(trimmed) || hashKey(trimmed)}`;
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

  let importedCount = 0;
  let skippedCount = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const isoDate = normalizeDate(r[dateIdx] ?? '');
    const signedCents = parseGoodbudgetAmount(r[amountIdx] ?? '');
    if (!isoDate || signedCents === null || signedCents === 0) {
      skippedCount += 1;
      continue;
    }

    const envLabel = envIdx >= 0 ? (r[envIdx] ?? '') : '';
    const accLabel = accIdx >= 0 ? (r[accIdx] ?? '') : '';
    const payee = (nameIdx >= 0 ? r[nameIdx] : '') || 'Goodbudget Import';
    const notes = notesIdx >= 0 ? (r[notesIdx] ?? '') : '';
    const statusRaw = statusIdx >= 0 ? (r[statusIdx] ?? '').toLowerCase() : '';
    const cleared =
      statusRaw === 'cleared' ||
      statusRaw === 'reconciled' ||
      statusRaw === 'yes' ||
      statusRaw === 'c' ||
      statusRaw === 'r';

    const absCents = Math.abs(signedCents);
    const envId = getOrCreateEnvelope(envLabel);
    const accId = getOrCreateAccount(accLabel);

    const isFill =
      signedCents > 0 &&
      envId !== 'unallocated' &&
      (!accId || /fill/i.test(payee));

    const kind: Transaction['kind'] =
      signedCents < 0 ? 'expense' : isFill ? 'fill' : 'income';

    const txId = `gb-${book}-${hashKey(`${isoDate}|${signedCents}|${payee}|${envLabel}|${accLabel}|${notes}|${i}`)}`;
    if (nextTransactions[txId]) {
      skippedCount += 1;
      continue;
    }

    const tx: Transaction = {
      id: txId,
      updatedAt: now,
      deviceId,
      deleted: false,
      book,
      kind,
      date: isoDate,
      payee,
      amountCents: absCents,
      accountId: kind === 'fill' ? undefined : accId ?? defaultAccountId,
      splits: [{ envelopeId: envId, amountCents: absCents }],
      notes,
      cleared,
    };

    nextTransactions[txId] = tx;
    newTxs.push(tx);
    importedCount += 1;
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
