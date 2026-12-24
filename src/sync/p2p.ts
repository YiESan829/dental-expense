import type {
  EncryptedEnvelope,
  SyncCredentials,
  SyncDelta,
  SyncManifest,
  VaultState,
} from '../domain/types';
import { buildManifest, computeDelta, isDeltaEmpty } from './crdt';
import { decryptPayload, deriveRoomTopic, encryptPayload } from './crypto';

export type SyncStatus = 'unpaired' | 'offline' | 'connecting' | 'connected' | 'syncing' | 'error';

export interface P2PClientCallbacks {
  getVault: () => VaultState | null;
  onDeltaReceived: (delta: SyncDelta) => void;
  onPeersChange: (peerCount: number) => void;
  onStatusChange: (status: SyncStatus, message?: string) => void;
}

interface TrysteroRoom {
  makeAction: <T>(
    name: string
  ) => [(data: T, targetPeers?: string | string[]) => Promise<void[]>, (cb: (data: T, peerId: string) => void) => void];
  onPeerJoin: (cb: (peerId: string) => void) => void;
  onPeerLeave: (cb: (peerId: string) => void) => void;
  getPeers: () => Record<string, RTCPeerConnection>;
  leave: () => Promise<void> | void;
}

export class P2PSyncClient {
  private callbacks: P2PClientCallbacks;
  private room: TrysteroRoom | null = null;
  private creds: SyncCredentials | null = null;
  private sendManifestAction: ((env: EncryptedEnvelope, peerId?: string) => Promise<void[]>) | null = null;
  private sendDeltaAction: ((env: EncryptedEnvelope, peerId?: string) => Promise<void[]>) | null = null;
  private peers = new Set<string>();

  constructor(callbacks: P2PClientCallbacks) {
    this.callbacks = callbacks;
  }

  async connect(creds: SyncCredentials): Promise<void> {
    this.disconnect();
    this.creds = creds;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.callbacks.onStatusChange('offline', 'Device is offline');
      return;
    }

    this.callbacks.onStatusChange('connecting');

    try {
      const topic = await deriveRoomTopic(creds.roomId, creds.passphrase);
      const { joinRoom } = await import('trystero/torrent');
      const room = joinRoom({ appId: 'dental-expense-pwa-v1' }, topic) as unknown as TrysteroRoom;
      this.room = room;

      const [sendManifest, onManifest] = room.makeAction<EncryptedEnvelope>('manifest');
      const [sendDelta, onDelta] = room.makeAction<EncryptedEnvelope>('delta');

      this.sendManifestAction = sendManifest;
      this.sendDeltaAction = sendDelta;

      onManifest(async (envelope, peerId) => {
        if (!this.creds) return;
        const vault = this.callbacks.getVault();
        if (!vault) return;
        try {
          const remoteManifest = await decryptPayload<SyncManifest>(envelope, this.creds.passphrase);
          const delta = computeDelta(vault, remoteManifest);
          if (!isDeltaEmpty(delta) && this.sendDeltaAction) {
            const encryptedDelta = await encryptPayload(delta, this.creds);
            await this.sendDeltaAction(encryptedDelta, peerId);
          }
        } catch {
          // Ignore unreadable payloads from mismatched passphrases
        }
      });

      onDelta(async (envelope) => {
        if (!this.creds) return;
        try {
          this.callbacks.onStatusChange('syncing');
          const delta = await decryptPayload<SyncDelta>(envelope, this.creds.passphrase);
          this.callbacks.onDeltaReceived(delta);
          this.callbacks.onStatusChange(this.peers.size > 0 ? 'connected' : 'connecting');
        } catch {
          this.callbacks.onStatusChange('error', 'Failed to decrypt peer update');
        }
      });

      room.onPeerJoin(async (peerId) => {
        this.peers.add(peerId);
        this.callbacks.onPeersChange(this.peers.size);
        this.callbacks.onStatusChange('connected');
        await this.sendManifestToPeer(peerId);
      });

      room.onPeerLeave((peerId) => {
        this.peers.delete(peerId);
        this.callbacks.onPeersChange(this.peers.size);
        this.callbacks.onStatusChange(this.peers.size > 0 ? 'connected' : 'connecting');
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect P2P sync';
      this.callbacks.onStatusChange('error', msg);
    }
  }

  private async sendManifestToPeer(peerId?: string): Promise<void> {
    if (!this.creds || !this.sendManifestAction) return;
    const vault = this.callbacks.getVault();
    if (!vault) return;
    const manifest = buildManifest(vault);
    const encrypted = await encryptPayload(manifest, this.creds);
    await this.sendManifestAction(encrypted, peerId);
  }

  async requestSync(): Promise<void> {
    if (this.peers.size === 0) return;
    this.callbacks.onStatusChange('syncing');
    await this.sendManifestToPeer();
    this.callbacks.onStatusChange('connected');
  }

  async broadcastVaultDelta(delta: SyncDelta): Promise<void> {
    if (!this.creds || !this.sendDeltaAction || this.peers.size === 0 || isDeltaEmpty(delta)) {
      return;
    }
    try {
      const encrypted = await encryptPayload(delta, this.creds);
      await this.sendDeltaAction(encrypted);
    } catch {
      // Best-effort broadcast; manifest reconciliation will catch up on reconnect
    }
  }

  disconnect(): void {
    if (this.room) {
      try {
        void this.room.leave();
      } catch {
        // ignore cleanup error
      }
      this.room = null;
    }
    this.sendManifestAction = null;
    this.sendDeltaAction = null;
    this.peers.clear();
    this.callbacks.onPeersChange(0);
    if (!this.creds) {
      this.callbacks.onStatusChange('unpaired');
    }
  }
}
