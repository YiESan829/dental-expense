import { openDB, type IDBPDatabase } from 'idb';
import type { SyncCredentials, VaultState } from '../domain/types';

const DB_NAME = 'dental-expense-pwa-v1';
const DB_VERSION = 1;
const STORE_KV = 'kv';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
      },
    });
  }
  return dbPromise;
}

export async function loadVault(): Promise<VaultState | null> {
  const db = await getDb();
  const data = await db.get(STORE_KV, 'vault');
  return (data as VaultState | undefined) ?? null;
}

export async function saveVault(state: VaultState): Promise<void> {
  const db = await getDb();
  await db.put(STORE_KV, state, 'vault');
}

export async function loadSyncCredentials(): Promise<SyncCredentials | null> {
  const db = await getDb();
  const data = await db.get(STORE_KV, 'syncCredentials');
  return (data as SyncCredentials | undefined) ?? null;
}

export async function saveSyncCredentials(creds: SyncCredentials | null): Promise<void> {
  const db = await getDb();
  if (creds === null) {
    await db.delete(STORE_KV, 'syncCredentials');
  } else {
    await db.put(STORE_KV, creds, 'syncCredentials');
  }
}

export async function getOrCreateDeviceId(): Promise<string> {
  const db = await getDb();
  const existing = await db.get(STORE_KV, 'deviceId');
  if (typeof existing === 'string' && existing.length > 0) {
    return existing;
  }
  const fresh =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  await db.put(STORE_KV, fresh, 'deviceId');
  return fresh;
}
