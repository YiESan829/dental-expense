import type { EncryptedEnvelope, SyncCredentials, SyncDelta, VaultState } from '../domain/types';
import { decryptPayload, encryptPayload } from './crypto';

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isValidCurrency(code: unknown): code is string {
  if (typeof code !== 'string' || !/^[A-Z]{3}$/.test(code)) return false;
  try {
    new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).format(1);
    return true;
  } catch {
    return false;
  }
}

function isValidSyncMetaRecord(rec: unknown): boolean {
  if (!isPlainObject(rec)) return false;
  return (
    typeof rec.id === 'string' &&
    rec.id.length > 0 &&
    typeof rec.updatedAt === 'number' &&
    Number.isFinite(rec.updatedAt) &&
    typeof rec.deviceId === 'string' &&
    typeof rec.deleted === 'boolean'
  );
}

function isValidCollection(col: unknown, requireSplits = false): boolean {
  if (!isPlainObject(col)) return false;
  for (const rec of Object.values(col)) {
    if (!isValidSyncMetaRecord(rec)) return false;
    if (requireSplits && !Array.isArray((rec as Record<string, unknown>).splits)) {
      return false;
    }
  }
  return true;
}

export function isValidVaultState(obj: unknown): obj is VaultState {
  if (!isPlainObject(obj)) return false;
  if (!isValidCollection(obj.envelopes)) return false;
  if (!isValidCollection(obj.accounts)) return false;
  if (!isValidCollection(obj.transactions, true)) return false;
  if (!isValidCollection(obj.scheduledItems, true)) return false;
  if (!isPlainObject(obj.settings)) return false;
  if (!isValidSyncMetaRecord(obj.settings)) return false;
  if (!isValidCurrency(obj.settings.currency)) return false;
  return true;
}

export function isValidSyncDelta(obj: unknown): obj is SyncDelta {
  if (!isPlainObject(obj)) return false;
  if (!Array.isArray(obj.envelopes) || !obj.envelopes.every(isValidSyncMetaRecord)) return false;
  if (!Array.isArray(obj.accounts) || !obj.accounts.every(isValidSyncMetaRecord)) return false;
  if (
    !Array.isArray(obj.transactions) ||
    !obj.transactions.every((t) => isValidSyncMetaRecord(t) && Array.isArray((t as Record<string, unknown>).splits))
  ) {
    return false;
  }
  if (
    !Array.isArray(obj.scheduledItems) ||
    !obj.scheduledItems.every((s) => isValidSyncMetaRecord(s) && Array.isArray((s as Record<string, unknown>).splits))
  ) {
    return false;
  }
  if (obj.settings !== undefined) {
    if (!isPlainObject(obj.settings) || !isValidSyncMetaRecord(obj.settings) || !isValidCurrency(obj.settings.currency)) {
      return false;
    }
  }
  return true;
}

export async function exportEncryptedSnapshot(
  state: VaultState,
  creds: SyncCredentials
): Promise<string> {
  const envelope = await encryptPayload(state, creds);
  return JSON.stringify(envelope, null, 2);
}

export async function importEncryptedSnapshot(
  jsonText: string,
  passphrase: string
): Promise<VaultState> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid or corrupted sync file (malformed JSON).');
  }

  const envelope = parsed as EncryptedEnvelope;
  const decrypted = await decryptPayload<VaultState>(envelope, passphrase);
  if (!isValidVaultState(decrypted)) {
    throw new Error('Invalid or corrupted sync file (unexpected data structure or currency).');
  }
  return decrypted;
}

export function exportPlainBackup(state: VaultState): string {
  return JSON.stringify(
    {
      format: 'dental-expense-backup-v1',
      exportedAt: new Date().toISOString(),
      vault: state,
    },
    null,
    2
  );
}

export function parsePlainBackup(jsonText: string): VaultState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid backup file (malformed JSON).');
  }

  const obj = isPlainObject(parsed) ? parsed : null;
  const candidate = obj?.vault ?? obj;
  if (!isValidVaultState(candidate)) {
    throw new Error('Invalid backup file (missing required budget tables or valid currency).');
  }
  return candidate;
}
