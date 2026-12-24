import type { Account, Book, Envelope, Transaction } from './types';
import { currentYearMonth as localCurrentYearMonth } from './date';

export type TransactionDraft = Omit<Transaction, 'id' | 'updatedAt' | 'deviceId' | 'deleted'>;

export interface AccountBalance {
  currentCents: number;
  clearedCents: number;
}

export interface EnvelopeBalance {
  availableCents: number;
  spentThisMonthCents: number;
  remainingDebtCents?: number;
}

export function isAssetAccount(type: Account['type']): boolean {
  return type !== 'credit';
}

export function validateTransaction(tx: TransactionDraft): string | null {
  if (!Number.isInteger(tx.amountCents) || tx.amountCents <= 0) {
    return 'Amount must be greater than $0.00.';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tx.date)) {
    return 'Please select a valid date.';
  }

  switch (tx.kind) {
    case 'expense':
    case 'income':
    case 'fill':
    case 'debt_payment': {
      if (tx.kind !== 'fill' && !tx.accountId) {
        return 'Please select an account.';
      }
      if (!tx.splits || tx.splits.length === 0) {
        return 'Please assign at least one envelope.';
      }
      let sum = 0;
      for (const split of tx.splits) {
        if (!Number.isInteger(split.amountCents) || split.amountCents <= 0) {
          return 'Every split line must have an amount greater than $0.00.';
        }
        sum += split.amountCents;
      }
      if (sum !== tx.amountCents) {
        return 'Split amounts must add up to the total transaction amount.';
      }
      return null;
    }
    case 'envelope_transfer': {
      if (!tx.fromEnvelopeId || !tx.toEnvelopeId) {
        return 'Please select both source and destination envelopes.';
      }
      if (tx.fromEnvelopeId === tx.toEnvelopeId) {
        return 'Source and destination envelopes must be different.';
      }
      return null;
    }
    case 'account_transfer': {
      if (!tx.accountId || !tx.toAccountId) {
        return 'Please select both source and destination accounts.';
      }
      if (tx.accountId === tx.toAccountId) {
        return 'Source and destination accounts must be different.';
      }
      return null;
    }
  }
}

export function computeAccountBalances(
  accounts: Account[],
  transactions: Transaction[],
  book: Book
): Record<string, AccountBalance> {
  const result: Record<string, AccountBalance> = {};

  for (const acc of accounts) {
    if (acc.deleted || acc.book !== book) continue;
    result[acc.id] = {
      currentCents: acc.openingBalanceCents,
      clearedCents: acc.openingBalanceCents,
    };
  }

  for (const tx of transactions) {
    if (tx.deleted || tx.book !== book) continue;

    const applyDelta = (accountId: string | undefined, delta: number) => {
      if (!accountId || !result[accountId]) return;
      result[accountId].currentCents += delta;
      if (tx.cleared) {
        result[accountId].clearedCents += delta;
      }
    };

    switch (tx.kind) {
      case 'expense':
        applyDelta(tx.accountId, -tx.amountCents);
        break;
      case 'income':
        applyDelta(tx.accountId, tx.amountCents);
        break;
      case 'account_transfer':
        applyDelta(tx.accountId, -tx.amountCents);
        applyDelta(tx.toAccountId, tx.amountCents);
        break;
      case 'debt_payment':
        applyDelta(tx.accountId, -tx.amountCents);
        if (tx.toAccountId) {
          applyDelta(tx.toAccountId, tx.amountCents);
        }
        break;
      case 'envelope_transfer':
      case 'fill':
        // No account balance impact
        break;
    }
  }

  return result;
}

export function computeUnallocatedCents(
  accounts: Account[],
  transactions: Transaction[],
  book: Book
): number {
  let unallocated = 0;

  for (const acc of accounts) {
    if (acc.deleted || acc.book !== book) continue;
    if (isAssetAccount(acc.type)) {
      unallocated += acc.openingBalanceCents;
    }
  }

  for (const tx of transactions) {
    if (tx.deleted || tx.book !== book) continue;

    switch (tx.kind) {
      case 'income':
        for (const split of tx.splits) {
          if (split.envelopeId === 'unallocated') {
            unallocated += split.amountCents;
          }
        }
        break;
      case 'expense':
        for (const split of tx.splits) {
          if (split.envelopeId === 'unallocated') {
            unallocated -= split.amountCents;
          }
        }
        break;
      case 'fill':
        for (const split of tx.splits) {
          if (split.envelopeId !== 'unallocated') {
            unallocated -= split.amountCents;
          }
        }
        break;
      case 'envelope_transfer':
        if (tx.fromEnvelopeId === 'unallocated') {
          unallocated -= tx.amountCents;
        }
        if (tx.toEnvelopeId === 'unallocated') {
          unallocated += tx.amountCents;
        }
        break;
      case 'account_transfer':
      case 'debt_payment':
        break;
    }
  }

  return unallocated;
}

export function computeEnvelopeBalances(
  envelopes: Envelope[],
  transactions: Transaction[],
  book: Book,
  currentYearMonth?: string
): Record<string, EnvelopeBalance> {
  const activeMonth = currentYearMonth ?? localCurrentYearMonth();
  const result: Record<string, EnvelopeBalance> = {};
  const debtPaid: Record<string, number> = {};

  for (const env of envelopes) {
    if (env.deleted || env.book !== book) continue;
    result[env.id] = {
      availableCents: 0,
      spentThisMonthCents: 0,
      ...(env.kind === 'debt'
        ? { remainingDebtCents: Math.max(0, env.startingDebtCents ?? 0) }
        : {}),
    };
    if (env.kind === 'debt') {
      debtPaid[env.id] = 0;
    }
  }

  for (const tx of transactions) {
    if (tx.deleted || tx.book !== book) continue;
    const inMonth = tx.date.startsWith(activeMonth);

    switch (tx.kind) {
      case 'fill':
      case 'income':
        for (const split of tx.splits) {
          if (split.envelopeId !== 'unallocated' && result[split.envelopeId]) {
            result[split.envelopeId].availableCents += split.amountCents;
          }
        }
        break;
      case 'expense':
        for (const split of tx.splits) {
          if (split.envelopeId !== 'unallocated' && result[split.envelopeId]) {
            result[split.envelopeId].availableCents -= split.amountCents;
            if (inMonth && !tx.isReconciliationAdjustment) {
              result[split.envelopeId].spentThisMonthCents += split.amountCents;
            }
          }
        }
        break;
      case 'debt_payment':
        for (const split of tx.splits) {
          if (split.envelopeId !== 'unallocated' && result[split.envelopeId]) {
            result[split.envelopeId].availableCents -= split.amountCents;
            if (inMonth) {
              result[split.envelopeId].spentThisMonthCents += split.amountCents;
            }
            if (debtPaid[split.envelopeId] !== undefined) {
              debtPaid[split.envelopeId] += split.amountCents;
            }
          }
        }
        break;
      case 'envelope_transfer':
        if (tx.fromEnvelopeId && tx.fromEnvelopeId !== 'unallocated' && result[tx.fromEnvelopeId]) {
          result[tx.fromEnvelopeId].availableCents -= tx.amountCents;
        }
        if (tx.toEnvelopeId && tx.toEnvelopeId !== 'unallocated' && result[tx.toEnvelopeId]) {
          result[tx.toEnvelopeId].availableCents += tx.amountCents;
        }
        break;
      case 'account_transfer':
        break;
    }
  }

  for (const env of envelopes) {
    if (env.deleted || env.book !== book || env.kind !== 'debt') continue;
    const starting = Math.max(0, env.startingDebtCents ?? 0);
    result[env.id].remainingDebtCents = Math.max(0, starting - (debtPaid[env.id] ?? 0));
  }

  return result;
}
