import type { SyncDelta, SyncManifest, SyncMeta, VaultState } from '../domain/types';

export function mergeRecord<T extends SyncMeta>(local: T | undefined, incoming: T): T {
  if (!local) return incoming;
  if (incoming.updatedAt > local.updatedAt) return incoming;
  if (incoming.updatedAt < local.updatedAt) return local;
  // Deterministic tie-breaker on identical timestamps
  if (incoming.deviceId > local.deviceId) return incoming;
  if (incoming.deviceId < local.deviceId) return local;
  // If same device & timestamp, tombstone wins to prevent resurrection
  return incoming.deleted ? incoming : local;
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

export function buildManifest(state: VaultState): SyncManifest {
  const mapTimes = <T extends SyncMeta>(col: Record<string, T>): Record<string, number> => {
    const res: Record<string, number> = {};
    for (const [id, rec] of Object.entries(col)) {
      res[id] = rec.updatedAt;
    }
    return res;
  };

  return {
    envelopes: mapTimes(state.envelopes),
    accounts: mapTimes(state.accounts),
    transactions: mapTimes(state.transactions),
    scheduledItems: mapTimes(state.scheduledItems),
    settingsUpdatedAt: state.settings.updatedAt,
  };
}

export function computeDelta(state: VaultState, remoteManifest: SyncManifest): SyncDelta {
  const diffCol = <T extends SyncMeta>(
    col: Record<string, T>,
    remote: Record<string, number>
  ): T[] => {
    const out: T[] = [];
    for (const [id, rec] of Object.entries(col)) {
      const remoteTs = remote[id];
      if (remoteTs === undefined || rec.updatedAt > remoteTs) {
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

  if (state.settings.updatedAt > remoteManifest.settingsUpdatedAt) {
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
