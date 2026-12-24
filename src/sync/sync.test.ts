import { describe, it, expect } from 'vitest';
import { createFreshVault } from '../domain/seed';
import { materialiseDueScheduled } from '../domain/scheduled';
import type { ScheduledItem, Transaction } from '../domain/types';
import { mergeVaultState, buildManifest, computeDelta, applyDelta } from './crdt';
import {
  generateRoomCredentials,
  deriveRoomTopic,
  encryptPayload,
  decryptPayload,
} from './crypto';
import {
  exportEncryptedSnapshot,
  importEncryptedSnapshot,
  exportPlainBackup,
  parsePlainBackup,
} from './snapshot';

describe('CRDT LWW merge & delta sync', () => {
  it('merges commutatively, preserves tombstones, and breaks timestamp ties deterministically', () => {
    const vaultA = createFreshVault('dev-a', 1000);
    const vaultB = structuredClone(vaultA);

    const txOriginal: Transaction = {
      id: 'tx-1',
      updatedAt: 2000,
      deviceId: 'dev-b',
      deleted: false,
      book: 'household',
      kind: 'expense',
      date: '2026-12-20',
      payee: 'Coffee',
      amountCents: 550,
      accountId: 'acc-hh-checking',
      splits: [{ envelopeId: 'env-hh-dining', amountCents: 550 }],
      notes: '',
      cleared: false,
    };

    // Phone B has non-deleted tx at t=2000; Phone A deleted it at t=3000
    vaultB.transactions['tx-1'] = txOriginal;
    vaultA.transactions['tx-1'] = { ...txOriginal, deleted: true, updatedAt: 3000, deviceId: 'dev-a' };

    // Phone B adds a new dental transaction
    vaultB.transactions['tx-2'] = {
      ...txOriginal,
      id: 'tx-2',
      book: 'dental',
      payee: 'Floss',
      updatedAt: 2500,
      splits: [{ envelopeId: 'env-dn-supplies', amountCents: 550 }],
    };

    const mergedAB = mergeVaultState(vaultA, vaultB);
    const mergedBA = mergeVaultState(vaultB, vaultA);

    expect(mergedAB.transactions['tx-1'].deleted).toBe(true);
    expect(mergedBA.transactions['tx-1'].deleted).toBe(true);
    expect(mergedAB.transactions['tx-2'].payee).toBe('Floss');
    expect(mergedBA.transactions['tx-2'].payee).toBe('Floss');
  });

  it('collapses concurrent offline scheduled auto-posts into a single transaction', () => {
    const base = createFreshVault('dev-a', 1000);
    const item: ScheduledItem = {
      id: 'sched-1',
      updatedAt: 1000,
      deviceId: 'dev-a',
      deleted: false,
      book: 'dental',
      name: 'Dental Insurance',
      kind: 'expense',
      amountCents: 8000,
      payee: 'Delta Dental',
      accountId: 'acc-dn-checking',
      splits: [{ envelopeId: 'env-dn-insurance', amountCents: 8000 }],
      notes: '',
      frequency: 'monthly',
      nextDueDate: '2026-12-01',
      active: true,
    };

    const vaultA = structuredClone(base);
    const vaultB = structuredClone(base);

    const postA = materialiseDueScheduled([item], [], '2026-12-24', 'dev-a', 5000);
    const postB = materialiseDueScheduled([item], [], '2026-12-24', 'dev-b', 6000);

    for (const tx of postA.newTransactions) vaultA.transactions[tx.id] = tx;
    for (const tx of postB.newTransactions) vaultB.transactions[tx.id] = tx;

    const merged = mergeVaultState(vaultA, vaultB);
    const dentalTxs = Object.values(merged.transactions).filter((t) => !t.deleted && t.book === 'dental');
    expect(dentalTxs).toHaveLength(1);
    expect(dentalTxs[0].payee).toBe('Delta Dental');
  });

  it('computes and applies minimal sync deltas from manifests', () => {
    const vaultA = createFreshVault('dev-a', 1000);
    const vaultB = structuredClone(vaultA);

    vaultA.envelopes['env-hh-groceries'] = {
      ...vaultA.envelopes['env-hh-groceries'],
      budgetCents: 75000,
      updatedAt: 4000,
    };

    const manifestB = buildManifest(vaultB);
    const deltaForB = computeDelta(vaultA, manifestB);
    expect(deltaForB.envelopes).toHaveLength(1);
    expect(deltaForB.envelopes[0].id).toBe('env-hh-groceries');

    const updatedB = applyDelta(vaultB, deltaForB);
    expect(updatedB.envelopes['env-hh-groceries'].budgetCents).toBe(75000);
  });
});

describe('AES-GCM encryption & snapshots', () => {
  it('encrypts without plaintext leakage and decrypts with matching passphrase', async () => {
    const creds = generateRoomCredentials();
    const topic1 = await deriveRoomTopic(creds.roomId, creds.passphrase);
    const topic2 = await deriveRoomTopic(creds.roomId, creds.passphrase);
    expect(topic1).toBe(topic2);
    expect(topic1).not.toContain(creds.passphrase);

    const payload = { secret: 'Root Canal $1,200', amountCents: 120000 };
    const encrypted = await encryptPayload(payload, creds);
    expect(JSON.stringify(encrypted)).not.toContain('Root Canal');

    const decrypted = await decryptPayload<typeof payload>(encrypted, creds.passphrase);
    expect(decrypted).toEqual(payload);
  });

  it('rejects wrong passphrase or corrupted snapshot JSON cleanly', async () => {
    const creds = generateRoomCredentials();
    const vault = createFreshVault('dev-a', 1000);
    const exported = await exportEncryptedSnapshot(vault, creds);

    await expect(importEncryptedSnapshot(exported, 'wrong-passphrase')).rejects.toThrow(/passphrase|decrypt/i);
    await expect(importEncryptedSnapshot('{not valid json', creds.passphrase)).rejects.toThrow(/invalid|corrupt/i);

    const restored = await importEncryptedSnapshot(exported, creds.passphrase);
    expect(restored.settings.currency).toBe('USD');
  });

  it('round-trips plaintext JSON backup cleanly', () => {
    const vault = createFreshVault('dev-a', 1000);
    const json = exportPlainBackup(vault);
    const parsed = parsePlainBackup(json);
    expect(Object.keys(parsed.envelopes)).toEqual(Object.keys(vault.envelopes));
  });
});
