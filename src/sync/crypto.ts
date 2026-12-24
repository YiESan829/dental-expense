import type { EncryptedEnvelope, SyncCredentials } from '../domain/types';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomChars(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

export function generateRoomCredentials(): SyncCredentials {
  const r = randomChars(12);
  const p = randomChars(16);
  return {
    roomId: `${r.slice(0, 4)}-${r.slice(4, 8)}-${r.slice(8, 12)}`,
    passphrase: `${p.slice(0, 4)}-${p.slice(4, 8)}-${p.slice(8, 12)}-${p.slice(12, 16)}`,
  };
}

export function encodePairingCode(creds: SyncCredentials): string {
  return `BUDGET1:${creds.roomId}:${creds.passphrase}`;
}

export function decodePairingCode(code: string): SyncCredentials | null {
  const trimmed = code.trim();
  const parts = trimmed.split(':');
  if (parts.length !== 3 || parts[0] !== 'BUDGET1') return null;
  const roomId = parts[1].trim();
  const passphrase = parts[2].trim();
  if (!roomId || !passphrase) return null;
  return { roomId, passphrase };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function deriveRoomTopic(roomId: string, passphrase: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(`dental-expense-v1:${roomId}:${passphrase}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return `de-${bytesToHex(new Uint8Array(hash)).slice(0, 32)}`;
}

const derivedKeyCache = new Map<string, Promise<CryptoKey>>();

function deriveAesKey(roomId: string, passphrase: string): Promise<CryptoKey> {
  const cacheKey = `${roomId}\0${passphrase}`;
  const cached = derivedKeyCache.get(cacheKey);
  if (cached) return cached;

  const promise = (async () => {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: enc.encode(`dental-expense-salt-v1:${roomId}`),
        iterations: 100_000,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  })();

  if (derivedKeyCache.size >= 8) {
    const firstKey = derivedKeyCache.keys().next().value;
    if (firstKey !== undefined) derivedKeyCache.delete(firstKey);
  }
  derivedKeyCache.set(cacheKey, promise);
  return promise;
}

export async function encryptPayload(
  data: unknown,
  creds: SyncCredentials
): Promise<EncryptedEnvelope> {
  const key = await deriveAesKey(creds.roomId, creds.passphrase);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

  return {
    version: 1,
    roomId: creds.roomId,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

export async function decryptPayload<T>(
  envelope: EncryptedEnvelope,
  passphrase: string
): Promise<T> {
  if (!envelope || envelope.version !== 1 || !envelope.roomId || !envelope.iv || !envelope.ciphertext) {
    throw new Error('Invalid or corrupted encrypted sync payload.');
  }
  const key = await deriveAesKey(envelope.roomId, passphrase);
  try {
    const iv = base64ToBytes(envelope.iv);
    const ciphertext = base64ToBytes(envelope.ciphertext);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    const json = new TextDecoder().decode(decrypted);
    return JSON.parse(json) as T;
  } catch {
    throw new Error('Unable to decrypt sync data. Check that your household passphrase is correct.');
  }
}
