import type { EncryptedEnvelope, SyncCredentials, VaultState } from '../domain/types';
import { decryptPayload, encryptPayload } from './crypto';

function isValidVaultState(obj: unknown): obj is VaultState {
  if (!obj || typeof obj !== 'object') return false;
  const v = obj as Record<string, unknown>;
  return (
    typeof v.envelopes === 'object' &&
    v.envelopes !== null &&
    typeof v.accounts === 'object' &&
    v.accounts !== null &&
    typeof v.transactions === 'object' &&
    v.transactions !== null &&
    typeof v.scheduledItems === 'object' &&
    v.scheduledItems !== null &&
    typeof v.settings === 'object' &&
    v.settings !== null
  );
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
    throw new Error('Invalid or corrupted sync file (unexpected data structure).');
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

  const obj = parsed as Record<string, unknown>;
  const candidate = obj?.vault ?? obj;
  if (!isValidVaultState(candidate)) {
    throw new Error('Invalid backup file (missing required budget tables).');
  }
  return candidate;
}
