import type { SyncDelta, SyncManifest, SyncMeta, SyncVersion, VaultState } from '../domain/types';

function compareVersions(a: SyncVersion, b: SyncVersion): number {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt - b.updatedAt;
  if (a.deviceId !== b.deviceId) return a.deviceId > b.deviceId ? 1 : -1;
  if (a.deleted !== b.deleted) return a.deleted ? 1 : -1;
  return 0;
}

export function mergeRecord<T extends SyncMeta>(local: T | undefined, incoming: T): T {
  if (!local) return incoming;
  return compareVersions(incoming, local) > 0 ? incoming : local;
}

function mergeCollection<T extends SyncMeta>(
  local: Record<string, T>,
  incoming?: Record<string, T>
): Record<string, T> {
  if (!incoming) return { ...local };
  const merged: Record<string, T> = { ...local };
  for (const [id, rec] of Object.entries(incoming)) {
    merged[id] = mergeRecord(merged[id], rec);
  }
  return merged;
}

export function mergeVaultState(local: VaultState, incoming: Partial<VaultState>): VaultState {
  return {
    envelopes: mergeCollection(local.envelopes, incoming.envelopes),
    accounts: mergeCollection(local.accounts, incoming.accounts),
    transactions: mergeCollection(local.transactions, incoming.transactions),
    scheduledItems: mergeCollection(local.scheduledItems, incoming.scheduledItems),
    settings: incoming.settings ? mergeRecord(local.settings, incoming.settings) : local.settings,
  };
}

function toVersion(rec: SyncMeta): SyncVersion {
  return { updatedAt: rec.updatedAt, deviceId: rec.deviceId, deleted: rec.deleted };
}

export function buildManifest(state: VaultState): SyncManifest {
  const mapVersions = <T extends SyncMeta>(col: Record<string, T>): Record<string, SyncVersion> => {
    const res: Record<string, SyncVersion> = {};
    for (const [id, rec] of Object.entries(col)) {
      res[id] = toVersion(rec);
    }
    return res;
  };

  return {
    envelopes: mapVersions(state.envelopes),
    accounts: mapVersions(state.accounts),
    transactions: mapVersions(state.transactions),
    scheduledItems: mapVersions(state.scheduledItems),
    settings: toVersion(state.settings),
  };
}

export function computeDelta(state: VaultState, remoteManifest: SyncManifest): SyncDelta {
  const diffCol = <T extends SyncMeta>(
    col: Record<string, T>,
    remote: Record<string, SyncVersion> | undefined
  ): T[] => {
    const out: T[] = [];
    for (const [id, rec] of Object.entries(col)) {
      const remoteVer = remote?.[id];
      if (!remoteVer || compareVersions(rec, remoteVer) > 0) {
        out.push(rec);
      }
    }
    return out;
  };

  const delta: SyncDelta = {
    envelopes: diffCol(state.envelopes, remoteManifest.envelopes),
    accounts: diffCol(state.accounts, remoteManifest.accounts),
    transactions: diffCol(state.transactions, remoteManifest.transactions),
    scheduledItems: diffCol(state.scheduledItems, remoteManifest.scheduledItems),
  };

  if (!remoteManifest.settings || compareVersions(state.settings, remoteManifest.settings) > 0) {
    delta.settings = state.settings;
  }

  return delta;
}

export function isDeltaEmpty(delta: SyncDelta): boolean {
  return (
    delta.envelopes.length === 0 &&
    delta.accounts.length === 0 &&
    delta.transactions.length === 0 &&
    delta.scheduledItems.length === 0 &&
    !delta.settings
  );
}

export function applyDelta(local: VaultState, delta: SyncDelta): VaultState {
  const toRecord = <T extends SyncMeta>(items: T[]): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const item of items) out[item.id] = item;
    return out;
  };

  return mergeVaultState(local, {
    envelopes: toRecord(delta.envelopes),
    accounts: toRecord(delta.accounts),
    transactions: toRecord(delta.transactions),
    scheduledItems: toRecord(delta.scheduledItems),
    settings: delta.settings,
  });
}
