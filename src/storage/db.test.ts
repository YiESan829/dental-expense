import { describe, it, expect } from 'vitest';
import { createFreshVault } from '../domain/seed';
import {
  loadVault,
  saveVault,
  loadSyncCredentials,
  saveSyncCredentials,
  getOrCreateDeviceId,
} from './db';

describe('IndexedDB storage', () => {
  it('persists and reloads VaultState, SyncCredentials, and a stable deviceId', async () => {
    const devId1 = await getOrCreateDeviceId();
    const devId2 = await getOrCreateDeviceId();
    expect(devId1).toBeTruthy();
    expect(devId1).toBe(devId2);

    const vault = createFreshVault(devId1, 12345);
    await saveVault(vault);
    const loaded = await loadVault();
    expect(loaded).not.toBeNull();
    expect(loaded?.settings.updatedAt).toBe(12345);
    expect(Object.keys(loaded?.envelopes ?? {})).toHaveLength(Object.keys(vault.envelopes).length);

    await saveSyncCredentials({ roomId: 'ROOM1234', passphrase: 'secret-phrase' });
    const creds = await loadSyncCredentials();
    expect(creds).toEqual({ roomId: 'ROOM1234', passphrase: 'secret-phrase' });

    await saveSyncCredentials(null);
    expect(await loadSyncCredentials()).toBeNull();
  });
});
