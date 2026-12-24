# Dental & Household Envelope Budget PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an offline-first, mobile-first Goodbudget-style envelope budgeting PWA with separate **Household** and **Dental** tabs and zero-hosting encrypted multi-phone sync (WebRTC P2P + one-tap encrypted sync file fallback), deployable statically on GitHub Pages.

**Architecture:** Local-first React 19 + TypeScript + Vite PWA storing normalized LWW-Element-Set records in IndexedDB (`idb`). All balances (envelopes, unallocated, accounts, debt remaining) are purely derived from the transaction ledger in integer cents. Multi-phone sync encrypts delta payloads with Web Crypto (`PBKDF2` + `AES-GCM`) and exchanges them over serverless WebRTC (`trystero`) or via Web Share / file snapshots.

**Tech Stack:** React 19, TypeScript, Vite, Tailwind CSS v4, `vite-plugin-pwa`, `lucide-react`, `idb`, `trystero`, `qrcode`, `jsqr`, Vitest, React Testing Library, GitHub Actions (GitHub Pages).

**Spec:** `docs/superpowers/specs/2026-12-24-dental-household-budget-design.md`

## Global Constraints

- All monetary values stored and computed in integer cents (`number`); zero floating-point arithmetic on money.
- Every domain record carries `SyncMeta` (`id`, `updatedAt`, `deviceId`, `deleted`); deletions are soft tombstones (`deleted: true`).
- Every domain record (`Envelope`, `Account`, `Transaction`, `ScheduledItem`) carries `book: 'household' | 'dental'`.
- All balances are derived from opening balances + non-deleted transactions; asset account (`checking`, `savings`, `cash`, `other`) opening balances fund `Unallocated`; `credit` account opening balances do not.
- Zero self-hosted backend servers; static Vite build with `base: '/dental-expense/'` for GitHub Pages.
- Zero plaintext financial data over WebRTC relays or `.sync.json` files (`PBKDF2` SHA-256 100,000 iterations + `AES-GCM` 256-bit).
- Scheduled auto-posting uses deterministic transaction IDs (`scheduledItem.id + ":" + dueDate`) so offline phones never create duplicate transactions.

## Review Focus

1. **Float rounding & malformed currency input** — `"$19.99"`, `"0.10"`, `"0.20"`, empty or negative strings must parse to exact integer cents or be rejected cleanly (`Task 1`).
2. **Offline concurrent scheduled auto-posting on two phones** — Two devices opening offline on the same due date must generate identical deterministic transaction IDs that collapse into one transaction on CRDT merge (`Task 3` & `Task 4`).
3. **Deleted record resurrection on sync** — A soft-deleted transaction on Phone A must remain deleted when merging an older non-deleted copy from Phone B, and must not affect derived balances (`Task 4` & `Task 2`).
4. **Wrong passphrase or corrupted encrypted sync file** — Decrypting with the wrong passphrase or malformed JSON must throw a descriptive error without mutating local state (`Task 4`).
5. **Split sum mismatch & cross-book isolation** — Split transactions whose lines do not sum to `amountCents` must be rejected, and switching between `household` and `dental` must never leak envelopes, balances, accounts, or CSV rows across books (`Task 2` & `Task 7`).

---

## File Structure

- `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/index.css`, `src/main.tsx`, `public/icon.svg`, `.github/workflows/deploy.yml`
- `src/domain/types.ts` — Core types & `SyncMeta`
- `src/domain/money.ts` — Exact cent parsing & formatting
- `src/domain/ledger.ts` — Pure derived balance calculations & transaction validation
- `src/domain/scheduled.ts` — Recurrence date math & deterministic due-item materialization
- `src/domain/seed.ts` — Fresh vault initialization with Household & Dental starter envelopes/accounts
- `src/sync/crdt.ts` — LWW-Element-Set merge, manifest & delta computation
- `src/sync/crypto.ts` — Room credential generation, topic hashing, PBKDF2 + AES-GCM encrypt/decrypt
- `src/sync/snapshot.ts` — Encrypted `.sync.json` export/import & plaintext JSON backup/fresh-vault restore
- `src/sync/p2p.ts` — `P2PSyncClient` wrapping `trystero`
- `src/storage/db.ts` — IndexedDB persistence (`idb`)
- `src/store/useBudgetStore.tsx` — React context + actions + IndexedDB write-through + live P2P sync wiring
- `src/components/AppShell.tsx` — Top **Household | Dental** tabs, Sync pill, 5-tab bottom nav, `+` FAB
- `src/views/EnvelopesView.tsx` — Unallocated card, Regular/Goal/Debt envelope groups, create/edit modal
- `src/components/FillEnvelopesModal.tsx` — Add / Set-to-Budget / Fill All to Budget flow
- `src/components/TransactionModal.tsx` — Expense, Income, Transfers, Debt Payment, Split Transactions
- `src/views/TransactionsView.tsx` — Search/filter ledger, cleared toggle, edit/delete
- `src/views/AccountsView.tsx` — Accounts list, create/edit, Reconcile modal
- `src/views/ReportsView.tsx` — Spending by Envelope, Income vs. Spending, Goal/Debt progress, CSV export
- `src/views/SyncMoreView.tsx` — QR Pairing, Join Household, Share/Import Encrypted Snapshot, Scheduled manager, Settings, JSON Backup/Restore
- `src/App.tsx` — Root composition

---

### Task 1: Project Scaffold, PWA Config, Domain Types & Money Helpers

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/index.css`, `public/icon.svg`, `src/test/setup.ts`
- Create: `src/domain/types.ts`, `src/domain/money.ts`
- Test: `src/domain/money.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `src/domain/types.ts`: `Book`, `SyncMeta`, `EnvelopeKind`, `BudgetPeriod`, `Envelope`, `AccountType`, `Account`, `TransactionKind`, `TransactionSplit`, `Transaction`, `RecurrenceFrequency`, `ScheduledItem`, `AppSettings`, `VaultState`, `SyncCredentials`, `EncryptedEnvelope`, `SyncManifest`, `SyncDelta`
  - `src/domain/money.ts`: `parseCents(input: string): number | null`, `formatCents(cents: number, currency?: string): string`

- [ ] **Step 1: Initialize Vite + React + TypeScript + Tailwind + Vitest + PWA dependencies**

Initialize `package.json` with React 19, Vite, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), `vite-plugin-pwa`, `lucide-react`, `idb`, `trystero`, `qrcode`, `@types/qrcode`, `jsqr`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `fake-indexeddb`. Configure `vite.config.ts` with `base: '/dental-expense/'` and `VitePWA` manifest (`name: 'Dental & Household Budget'`, `display: 'standalone'`). Configure `vitest` with `jsdom` environment and `src/test/setup.ts`.

- [ ] **Step 2: Write the failing test for `parseCents` and `formatCents`**

```ts
// src/domain/money.test.ts
import { describe, it, expect } from 'vitest';
import { parseCents, formatCents } from './money';

describe('money helpers', () => {
  it('parses valid currency strings to exact integer cents without float drift', () => {
    expect(parseCents('19.99')).toBe(1999);
    expect(parseCents('$1,234.56')).toBe(123456);
    expect(parseCents('0.10')).toBe(10);
    expect(parseCents('0.20')).toBe(20);
    expect(parseCents('42')).toBe(4200);
    expect(parseCents('0')).toBe(0);
  });

  it('rejects malformed or negative strings', () => {
    expect(parseCents('')).toBeNull();
    expect(parseCents('abc')).toBeNull();
    expect(parseCents('-5.00')).toBeNull();
    expect(parseCents('12.345')).toBeNull();
  });

  it('formats positive and negative cents cleanly', () => {
    expect(formatCents(1999, 'USD')).toBe('$19.99');
    expect(formatCents(-50000, 'USD')).toBe('-$500.00');
    expect(formatCents(0, 'USD')).toBe('$0.00');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/domain/money.test.ts`
Expected: FAIL (module `./money` not found)

- [ ] **Step 4: Implement `src/domain/types.ts` and `src/domain/money.ts`**

Define all domain interfaces in `src/domain/types.ts` matching Spec Sections 5 & 6. Implement `parseCents(input: string): number | null` using regex digit/decimal splitting (no `Math.round(parseFloat(x) * 100)`) and `formatCents(cents: number, currency = 'USD'): string` using `Intl.NumberFormat`.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/domain/money.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.json vite.config.ts index.html src/index.css public/icon.svg src/test/setup.ts src/domain/types.ts src/domain/money.ts src/domain/money.test.ts
git commit -m "chore: scaffold PWA project and add domain types and cent-safe money helpers"
```

---

### Task 2: Pure Ledger Derivation Engine & Transaction Validation

**Files:**
- Create: `src/domain/ledger.ts`
- Test: `src/domain/ledger.test.ts`

**Interfaces:**
- Consumes: `src/domain/types.ts` (`Book`, `Envelope`, `Account`, `Transaction`)
- Produces:
  - `validateTransaction(tx: Omit<Transaction, 'id' | 'updatedAt' | 'deviceId' | 'deleted'>): string | null`
  - `computeAccountBalances(accounts: Account[], transactions: Transaction[], book: Book): Record<string, { currentCents: number; clearedCents: number }>`
  - `computeEnvelopeBalances(envelopes: Envelope[], transactions: Transaction[], book: Book): Record<string, { availableCents: number; spentThisMonthCents: number; remainingDebtCents?: number }>`
  - `computeUnallocatedCents(accounts: Account[], transactions: Transaction[], book: Book): number`

- [ ] **Step 1: Write the failing tests for ledger math, debt payoff, tombstones, splits, and book isolation**

```ts
// src/domain/ledger.test.ts
import { describe, it, expect } from 'vitest';
import {
  validateTransaction,
  computeAccountBalances,
  computeEnvelopeBalances,
  computeUnallocatedCents,
} from './ledger';
```
Cover:
- Asset account (`checking`, `cash`) opening balances fund `Unallocated`; `credit` opening balance does not.
- `fill` reduces `Unallocated` and increases target envelope `availableCents`.
- `expense` with 2 splits reduces both envelopes and the account; deleted (`deleted: true`) transactions are ignored.
- `debt_payment` reduces `debt` envelope `availableCents`, reduces `remainingDebtCents` from `startingDebtCents`, deducts from paying account, and credits linked `credit` account.
- `account_transfer` moves balance between accounts without changing any envelope or `Unallocated`.
- `envelope_transfer` moves balance between envelopes (or to/from `unallocated`) without changing account balances.
- `validateTransaction` rejects split sums that do not equal `amountCents` and rejects `amountCents <= 0`.
- Cross-book isolation: `dental` accounts/transactions never affect `household` balances and vice versa.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/domain/ledger.test.ts`
Expected: FAIL (`./ledger` not found)

- [ ] **Step 3: Implement `src/domain/ledger.ts`**

Filter out `deleted: true` records and records whose `book !== book`. Compute all balances deterministically in integer cents matching Spec Sections 5.1–5.4.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/domain/ledger.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/domain/ledger.ts src/domain/ledger.test.ts
git commit -m "feat: implement pure ledger derivation engine and transaction validation"
```

---

### Task 3: Deterministic Scheduled Transactions & Starter Vault Seeding

**Files:**
- Create: `src/domain/scheduled.ts`, `src/domain/seed.ts`
- Test: `src/domain/scheduled.test.ts`

**Interfaces:**
- Consumes: `src/domain/types.ts` (`ScheduledItem`, `Transaction`, `VaultState`)
- Produces:
  - `advanceDate(isoDate: string, frequency: RecurrenceFrequency): string`
  - `buildDeterministicTxId(scheduledId: string, dueDate: string): string`
  - `materialiseDueScheduled(items: ScheduledItem[], existingTxs: Transaction[], todayIso: string, deviceId: string, now: number): { newTransactions: Transaction[]; updatedItems: ScheduledItem[] }`
  - `createFreshVault(deviceId: string, now: number): VaultState`

- [ ] **Step 1: Write the failing tests for recurrence math, deterministic IDs, and fresh vault seed**

```ts
// src/domain/scheduled.test.ts
import { describe, it, expect } from 'vitest';
import { advanceDate, buildDeterministicTxId, materialiseDueScheduled } from './scheduled';
import { createFreshVault } from './seed';
```
Cover:
- `advanceDate` handles `weekly` (+7d), `biweekly` (+14d), `monthly` (clamping Jan 31 → Feb 28/29), `yearly`.
- `materialiseDueScheduled` posts all overdue occurrences up to `todayIso`, uses `buildDeterministicTxId(item.id, dueDate)` so two devices running offline on the same day produce identical `id`s, skips already-existing IDs, and advances `nextDueDate`.
- `createFreshVault` creates both `household` and `dental` starter envelopes (matching Spec Section 5.1) and default accounts without mixing books.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/domain/scheduled.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `src/domain/scheduled.ts` and `src/domain/seed.ts`**

Use pure UTC date arithmetic (`YYYY-MM-DD`) to avoid timezone day-shift bugs. Return `sched:${scheduledId}:${dueDate}` from `buildDeterministicTxId`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/domain/scheduled.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/domain/scheduled.ts src/domain/seed.ts src/domain/scheduled.test.ts
git commit -m "feat: add deterministic scheduled transaction materializer and starter vault seed"
```

---

### Task 4: CRDT LWW Merge, AES-GCM Encryption, Snapshot/Backup & IndexedDB Storage

**Files:**
- Create: `src/sync/crdt.ts`, `src/sync/crypto.ts`, `src/sync/snapshot.ts`, `src/storage/db.ts`
- Test: `src/sync/sync.test.ts`, `src/storage/db.test.ts`

**Interfaces:**
- Consumes: `src/domain/types.ts`
- Produces:
  - `src/sync/crdt.ts`: `mergeRecord<T extends SyncMeta>(a: T | undefined, b: T): T`, `mergeVaultState(local: VaultState, incoming: Partial<VaultState>): VaultState`, `buildManifest(state: VaultState): SyncManifest`, `computeDelta(state: VaultState, remoteManifest: SyncManifest): SyncDelta`
  - `src/sync/crypto.ts`: `generateRoomCredentials(): SyncCredentials`, `deriveRoomTopic(roomId: string, passphrase: string): Promise<string>`, `encryptPayload(data: unknown, creds: SyncCredentials): Promise<EncryptedEnvelope>`, `decryptPayload<T>(envelope: EncryptedEnvelope, passphrase: string): Promise<T>`
  - `src/sync/snapshot.ts`: `exportEncryptedSnapshot(state: VaultState, creds: SyncCredentials): Promise<string>`, `importEncryptedSnapshot(jsonText: string, passphrase: string): Promise<VaultState>`, `exportPlainBackup(state: VaultState): string`, `parsePlainBackup(jsonText: string): VaultState`
  - `src/storage/db.ts`: `loadVault(): Promise<VaultState | null>`, `saveVault(state: VaultState): Promise<void>`, `loadSyncCredentials(): Promise<SyncCredentials | null>`, `saveSyncCredentials(creds: SyncCredentials | null): Promise<void>`, `getOrCreateDeviceId(): Promise<string>`

- [ ] **Step 1: Write the failing tests for CRDT merge, encryption, snapshot errors, and IndexedDB**

Cover:
- `mergeVaultState` is commutative & idempotent; higher `updatedAt` wins; tie breaks by lexicographical `deviceId`.
- Tombstone preservation: deleted record on Phone A stays deleted when merging older non-deleted record from Phone B.
- Two phones independently materializing the same scheduled transaction (same deterministic ID) merge into a single transaction.
- `encryptPayload` → `decryptPayload` round-trip succeeds with right passphrase and produces zero plaintext leakage in ciphertext.
- Wrong passphrase or corrupted JSON in `importEncryptedSnapshot` rejects with a clear error message.
- `db.ts` round-trips `VaultState` and `SyncCredentials` using `fake-indexeddb`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/sync/sync.test.ts src/storage/db.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `src/sync/crdt.ts`, `src/sync/crypto.ts`, `src/sync/snapshot.ts`, and `src/storage/db.ts`**

Use standard Web Crypto API (`crypto.subtle`) for `PBKDF2` (100,000 iterations, SHA-256) and `AES-GCM` (256-bit, random 12-byte IV). Use `idb` (`openDB`) for `vault` and `meta` object stores.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/sync/sync.test.ts src/storage/db.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/sync/crdt.ts src/sync/crypto.ts src/sync/snapshot.ts src/storage/db.ts src/sync/sync.test.ts src/storage/db.test.ts
git commit -m "feat: add LWW CRDT merge, AES-GCM encryption, snapshots, and IndexedDB storage"
```

---

### Task 5: Serverless WebRTC P2P Sync Client & Budget Store

**Files:**
- Create: `src/sync/p2p.ts`, `src/store/useBudgetStore.tsx`
- Test: `src/store/useBudgetStore.test.tsx`

**Interfaces:**
- Consumes: `src/domain/*`, `src/sync/*`, `src/storage/db.ts`
- Produces:
  - `src/sync/p2p.ts`: `class P2PSyncClient` (`connect(creds)`, `disconnect()`, `broadcastDelta(delta)`, `requestSync()`, callbacks `onPeersChange`, `onDeltaReceived`, `onStatusChange`)
  - `src/store/useBudgetStore.tsx`: `BudgetProvider`, `useBudgetStore()` exposing `vault`, `activeBook`, `setActiveBook`, `syncStatus`, `peerCount`, `syncCredentials`, CRUD methods (`saveEnvelope`, `deleteEnvelope`, `saveAccount`, `deleteAccount`, `saveTransaction`, `deleteTransaction`, `fillEnvelopes`, `saveScheduledItem`, `deleteScheduledItem`, `postDueScheduledNow`, `updateSettings`), sync methods (`createHouseholdRoom`, `joinHouseholdRoom`, `leaveHouseholdRoom`, `exportSyncSnapshot`, `importSyncSnapshot`, `exportJsonBackup`, `restoreJsonBackup`).

- [ ] **Step 1: Write the failing tests for `useBudgetStore`**

Cover:
- First launch seeds fresh vault with both `household` and `dental` books and persists to IndexedDB.
- Switching `activeBook` toggles between `household` and `dental`.
- `fillEnvelopes`, `saveTransaction`, `deleteTransaction` (soft-delete tombstone), and `restoreJsonBackup` (generates fresh room / unpairs) update state and persist to IndexedDB.
- Applying an incoming encrypted sync snapshot merges cleanly without losing local edits.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/store/useBudgetStore.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `src/sync/p2p.ts` and `src/store/useBudgetStore.tsx`**

Wrap `trystero/torrent` (or `trystero/nostr` with graceful offline fallback) in `P2PSyncClient` using `deriveRoomTopic` and `encryptPayload`/`decryptPayload` for `manifest` and `delta` actions. Wire `BudgetProvider` to load from IndexedDB on mount, materialize due scheduled transactions, auto-connect `P2PSyncClient` when `syncCredentials` exist, and broadcast deltas on local mutations.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/store/useBudgetStore.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/sync/p2p.ts src/store/useBudgetStore.tsx src/store/useBudgetStore.test.tsx
git commit -m "feat: add serverless WebRTC P2P sync client and BudgetProvider store"
```

---

### Task 6: Core Mobile UI — AppShell, Envelopes, Fill Envelopes, Transactions & Accounts/Reconcile

**Files:**
- Create: `src/components/AppShell.tsx`, `src/views/EnvelopesView.tsx`, `src/components/FillEnvelopesModal.tsx`, `src/components/TransactionModal.tsx`, `src/views/TransactionsView.tsx`, `src/views/AccountsView.tsx`
- Test: `src/views/CoreFlows.test.tsx`

**Interfaces:**
- Consumes: `src/store/useBudgetStore.tsx`, `src/domain/ledger.ts`, `src/domain/money.ts`
- Produces:
  - `AppShell`, `EnvelopesView`, `FillEnvelopesModal`, `TransactionModal`, `TransactionsView`, `AccountsView`

- [ ] **Step 1: Write the failing UI integration tests for core Goodbudget flows**

Cover:
- Switching between **Household** and **Dental** tabs displays each tab's own envelopes and balances with zero cross-leakage.
- Logging an Expense updates the envelope balance and appears in Transactions.
- Logging a Split Expense enforces exact split sum matching before allowing save.
- Filling envelopes via **Fill All to Budget** moves funds from Unallocated into envelopes.
- Reconciling an account lets the user enter a statement balance, toggle cleared transactions, and post an adjustment.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/views/CoreFlows.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement the 6 UI files**

Design mobile-first, clean, high-contrast Goodbudget-inspired layout with Tailwind CSS v4:
- Sticky top bar with segmented **Household | Dental** tabs and compact sync status pill.
- Fixed bottom 5-tab navigation (`Envelopes`, `Transactions`, `Accounts`, `Reports`, `More`) + floating `+` button.
- Color-coded envelope progress bars (emerald / amber / rose), grouped by Regular, Annual/Goal, and Debt.
- Full support for `expense`, `income`, `envelope_transfer`, `account_transfer`, `debt_payment`, and split lines in `TransactionModal`.
- Account list + Reconcile modal in `AccountsView`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/views/CoreFlows.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/AppShell.tsx src/views/EnvelopesView.tsx src/components/FillEnvelopesModal.tsx src/components/TransactionModal.tsx src/views/TransactionsView.tsx src/views/AccountsView.tsx src/views/CoreFlows.test.tsx
git commit -m "feat: build mobile-first AppShell, Envelopes, Fill, Transactions, and Accounts views"
```

---

### Task 7: Reports, CSV Export, Sync/Pairing UI, Root App & GitHub Pages Deploy

**Files:**
- Create: `src/domain/csv.ts`, `src/views/ReportsView.tsx`, `src/views/SyncMoreView.tsx`, `src/App.tsx`, `src/main.tsx`, `.github/workflows/deploy.yml`
- Test: `src/views/ReportsAndSync.test.tsx`

**Interfaces:**
- Consumes: `src/store/useBudgetStore.tsx`, `src/domain/*`, `src/sync/*`, `src/components/*`, `src/views/*`
- Produces:
  - `src/domain/csv.ts`: `buildTransactionsCsv(transactions, envelopes, accounts, book): string`
  - Complete runnable PWA in `src/App.tsx` and GitHub Pages workflow in `.github/workflows/deploy.yml`

- [ ] **Step 1: Write the failing tests for CSV export (book-isolated), Reports, and Sync/Pairing UI**

Cover:
- `buildTransactionsCsv` exports only the requested book's non-deleted transactions with properly escaped CSV fields.
- `ReportsView` renders Spending by Envelope, Income vs. Spending, Goal/Debt progress, and switches cleanly between `Current Tab` and `Combined`.
- `SyncMoreView` creates a Household pairing room, renders the pairing code/QR, allows joining with a pairing code, and exposes Share/Import Sync File, Scheduled Transactions manager, and JSON Backup/Restore.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/views/ReportsAndSync.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement `src/domain/csv.ts`, `src/views/ReportsView.tsx`, `src/views/SyncMoreView.tsx`, `src/App.tsx`, `src/main.tsx`, and `.github/workflows/deploy.yml`**

Include lightweight responsive SVG charts in `ReportsView`, QR generation (`qrcode.toDataURL`) + camera/paste Join flow in `SyncMoreView`, Web Share API (`navigator.share`) with download fallback for `.sync.json`, and a GitHub Actions workflow deploying `dist/` to GitHub Pages on push to `main`.

- [ ] **Step 4: Run full test suite and production build**

Run: `npx vitest run && npm run build`
Expected: All tests PASS and Vite production + PWA build succeeds cleanly with zero TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add src/domain/csv.ts src/views/ReportsView.tsx src/views/SyncMoreView.tsx src/App.tsx src/main.tsx .github/workflows/deploy.yml src/views/ReportsAndSync.test.tsx
git commit -m "feat: add Reports, CSV export, QR/P2P Sync UI, root App, and GitHub Pages deploy"
```
