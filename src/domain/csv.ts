import type { Account, Book, Envelope, Transaction } from './types';
import { centsToInput } from './money';

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildTransactionsCsv(
  transactions: Transaction[],
  envelopes: Envelope[],
  accounts: Account[],
  book: Book
): string {
  const envMap: Record<string, string> = { unallocated: 'Unallocated' };
  for (const e of envelopes) envMap[e.id] = e.name;

  const accMap: Record<string, string> = {};
  for (const a of accounts) accMap[a.id] = a.name;

  const header = ['Date', 'Book', 'Type', 'Payee', 'Envelope', 'Account', 'Amount', 'Cleared', 'Notes'];
  const rows: string[][] = [header];

  const filtered = transactions
    .filter((t) => !t.deleted && t.book === book)
    .sort((a, b) => (b.date !== a.date ? b.date.localeCompare(a.date) : b.updatedAt - a.updatedAt));

  for (const tx of filtered) {
    const accountLabel = tx.accountId ? accMap[tx.accountId] ?? '' : '';
    if (tx.splits.length > 0) {
      for (const split of tx.splits) {
        rows.push([
          tx.date,
          tx.book,
          tx.kind,
          tx.payee,
          envMap[split.envelopeId] ?? split.envelopeId,
          accountLabel,
          centsToInput(split.amountCents),
          tx.cleared ? 'Yes' : 'No',
          tx.notes,
        ]);
      }
    } else {
      const envLabel =
        tx.kind === 'envelope_transfer'
          ? `${envMap[tx.fromEnvelopeId ?? 'unallocated'] ?? ''} -> ${envMap[tx.toEnvelopeId ?? 'unallocated'] ?? ''}`
          : tx.kind === 'account_transfer'
            ? `Transfer to ${accMap[tx.toAccountId ?? ''] ?? ''}`
            : '';
      rows.push([
        tx.date,
        tx.book,
        tx.kind,
        tx.payee,
        envLabel,
        accountLabel,
        centsToInput(tx.amountCents),
        tx.cleared ? 'Yes' : 'No',
        tx.notes,
      ]);
    }
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
