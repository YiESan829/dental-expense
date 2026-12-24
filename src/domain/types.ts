export type Book = 'household' | 'dental';

export interface SyncMeta {
  id: string;
  updatedAt: number;
  deviceId: string;
  deleted: boolean;
}

export type EnvelopeKind = 'regular' | 'goal' | 'debt';
export type BudgetPeriod = 'monthly' | 'biweekly' | 'weekly';

export interface Envelope extends SyncMeta {
  book: Book;
  name: string;
  kind: EnvelopeKind;
  budgetCents: number;
  period: BudgetPeriod;
  goalTargetCents?: number;
  goalTargetDate?: string; // YYYY-MM-DD
  startingDebtCents?: number;
  linkedAccountId?: string;
  sortOrder: number;
  archived?: boolean;
}

export type AccountType = 'checking' | 'savings' | 'credit' | 'cash' | 'other';

export interface Account extends SyncMeta {
  book: Book;
  name: string;
  type: AccountType;
  openingBalanceCents: number; // Negative for starting credit card balance owed
  archived?: boolean;
}

export type TransactionKind =
  | 'expense'
  | 'income'
  | 'envelope_transfer'
  | 'account_transfer'
  | 'debt_payment'
  | 'fill';

export interface TransactionSplit {
  envelopeId: string | 'unallocated';
  amountCents: number; // Positive integer cents
}

export interface Transaction extends SyncMeta {
  book: Book;
  kind: TransactionKind;
  date: string; // YYYY-MM-DD
  payee: string;
  amountCents: number; // Positive integer cents
  accountId?: string; // Paying / receiving account (not used for envelope_transfer or fill)
  toAccountId?: string; // Destination account for account_transfer or linked credit account for debt_payment
  fromEnvelopeId?: string | 'unallocated'; // Source for envelope_transfer
  toEnvelopeId?: string | 'unallocated'; // Destination for envelope_transfer
  splits: TransactionSplit[]; // Used by expense, income, fill, debt_payment
  notes: string;
  cleared: boolean;
  isReconciliationAdjustment?: boolean;
  scheduledSourceKey?: string;
}

export type RecurrenceFrequency = 'weekly' | 'biweekly' | 'monthly' | 'yearly';

export interface ScheduledItem extends SyncMeta {
  book: Book;
  name: string;
  kind: 'expense' | 'income' | 'fill' | 'debt_payment';
  amountCents: number;
  payee: string;
  accountId?: string;
  toAccountId?: string;
  splits: TransactionSplit[];
  notes: string;
  frequency: RecurrenceFrequency;
  nextDueDate: string; // YYYY-MM-DD
  active: boolean;
}

export interface AppSettings extends SyncMeta {
  currency: string;
}

export interface VaultState {
  envelopes: Record<string, Envelope>;
  accounts: Record<string, Account>;
  transactions: Record<string, Transaction>;
  scheduledItems: Record<string, ScheduledItem>;
  settings: AppSettings;
}

export interface SyncCredentials {
  roomId: string;
  passphrase: string;
}

export interface EncryptedEnvelope {
  version: 1;
  roomId: string;
  iv: string; // base64
  ciphertext: string; // base64
}

export interface SyncVersion {
  updatedAt: number;
  deviceId: string;
  deleted: boolean;
}

export interface SyncManifest {
  envelopes: Record<string, SyncVersion>;
  accounts: Record<string, SyncVersion>;
  transactions: Record<string, SyncVersion>;
  scheduledItems: Record<string, SyncVersion>;
  settings: SyncVersion;
}

export interface SyncDelta {
  envelopes: Envelope[];
  accounts: Account[];
  transactions: Transaction[];
  scheduledItems: ScheduledItem[];
  settings?: AppSettings;
}
