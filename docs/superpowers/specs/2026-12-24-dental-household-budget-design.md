# Dental & Household Envelope Budget PWA — Design Spec

**Date:** 2026-12-24  
**Repository:** `YiESan829/dental-expense`  
**Reference:** Goodbudget (envelope budgeting system)

---

## 1. Intent & Why

The user currently uses **Goodbudget** to manage expenses and wants their own replacement app with:
- Full Goodbudget-style envelope budgeting functionality.
- **Separate tabs for Dental and Household expenses** so the two areas stay cleanly isolated.
- **Multi-phone sharing** (syncing between two phones) **without hosting a backend server**.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Goodbudget Feature Parity:** Envelopes (Regular, Annual/Goal, Debt), Fill Envelopes from Unallocated/Income, Expenses/Income/Transfers/Split Transactions, Accounts & Reconciliation, Scheduled/Recurring Transactions & Fills, Reports, and CSV Export.
- **Two Separate Books in One App:** Dedicated top-level **Household** and **Dental** tabs so envelopes, accounts, transactions, scheduled items, and reports never collide.
- **Zero-Hosting Multi-Phone Sync:** Static PWA deployable on GitHub Pages with encrypted peer-to-peer WebRTC sync when both phones are open, plus a one-tap encrypted sync-file share/import fallback (AirDrop, Messages, WhatsApp, Files) when the other phone is offline.
- **Offline-First & Mobile-First:** Installable on iOS and Android ("Add to Home Screen"), fast one-handed expense entry, works with zero internet connection.

### Non-Goals
- Automatic bank feed / Plaid integration (manual entry + reconciliation, matching Goodbudget).
- Multi-currency conversion within a single book (single configurable display currency, default USD).
- Self-hosted backend servers, databases, or paid cloud infrastructure.

### Anti-Goals
- **Duplicate or lost transactions during sync:** Opening the app on two phones offline and later syncing must never silently overwrite the other phone's entries or double-post scheduled transactions.
- **Plaintext financial data on third-party relays:** Any data crossing WebRTC signaling or sync files must be end-to-end encrypted with the household passphrase.
- **Floating-point penny drift:** All monetary amounts must be stored and calculated in integer cents.

---

## 3. Approaches Considered

| Approach | How It Works | Trade-offs | Decision |
|---|---|---|---|
| **1. Static PWA (GitHub Pages) + Encrypted P2P WebRTC Sync + File Fallback** | Offline-first React/TypeScript PWA with IndexedDB, encrypted CRDT sync over serverless WebRTC (`trystero`), plus one-tap Share/Import encrypted snapshot fallback. | Works on iOS & Android with zero hosting and no App Store setup. Live sync requires both phones open together; file fallback handles async sync. | **Selected by user** |
| **2. Static PWA + Manual/Cloud File Sync Only** | Same offline PWA, but syncing is only done via manual export/import of encrypted merge files. | Simplest networking, works asynchronously, but requires manual steps every time. | Rejected |
| **3. Native Mobile App (React Native / Expo)** | Native iOS/Android app with local-first P2P/file sync. | Native feel, but requires Expo Go, Apple Developer account (\$99/yr) / TestFlight, or APK sideloading to install on two phones. | Rejected |

---

## 4. User Experience & Information Architecture

### Top-Level Structure *(Our Call — confirm on approval)*
- **Top Bar:**
  - Segmented book switcher with two prominent tabs: **Household** and **Dental**.
  - Compact **Sync Status Pill** (shows `Offline`, `Syncing`, `Synced`, or peer count; tapping opens Sync panel).
- **Bottom Navigation (5 tabs, Goodbudget-style):**
  1. **Envelopes** — Primary home screen showing Unallocated balance, "Fill Envelopes" action, and grouped envelopes (Regular, Annual/Goal, Debt) with progress bars and remaining balances.
  2. **Transactions** — Chronological ledger with search, filters (envelope, account, type, date range), cleared status, and tap-to-edit.
  3. **Accounts** — Checking, Savings, Credit Card, Cash accounts with current & cleared balances and a **Reconcile** workflow.
  4. **Reports** — Spending by Envelope chart, Income vs. Spending monthly chart, Goal/Debt progress, and CSV export.
  5. **More / Sync** — Household Pairing (QR code + copyable room code), Live P2P Sync controls, Share/Import Encrypted Snapshot, Scheduled Transactions manager, Currency & Book settings, JSON Backup/Restore.
- **Floating Action Button (`+`):** Available on Envelopes, Transactions, and Accounts to log an Expense, Income, Split, or Transfer in minimal taps.

### Separation of Dental & Household Books
- Every domain record (`Envelope`, `Account`, `Transaction`, `ScheduledItem`) carries a `book: 'household' | 'dental'` field.
- Switching the top tab between **Household** and **Dental** scopes Envelopes, Unallocated balance, Fill Envelopes, Transactions, Accounts, Scheduled items, and Reports to the active book.
- **Reports** includes an optional toggle (`Current Tab` vs. `Combined`) so the user can view combined totals when needed without mixing day-to-day ledgers.
- Both books live inside one synced household database, so pairing two phones automatically syncs both **Household** and **Dental** data.

---

## 5. Core Domain Features (Goodbudget Parity)

### 5.1 Envelopes
- **Types:**
  - `regular`: Recurring budget amount per period (`monthly`, `biweekly`, `weekly`), tracks spent vs. budgeted with rollover balance.
  - `goal` (Annual / Savings): Target amount + optional target date, tracks saved progress.
  - `debt`: Tracks `startingDebtCents`, `monthlyBudgetCents` (planned payment), optional `linkedAccountId` (if tied to a `credit`/loan account), and derived `remainingDebtCents = max(0, startingDebtCents - sum(debt_payment transactions for this envelope))`. Like regular envelopes, you **Fill** a debt envelope from Unallocated to budget cash for the payment; making a `debt_payment` spends that budgeted cash and reduces `remainingDebtCents` (and credits the linked `credit` account if set). *(Our Call)*
- **Visuals:** Progress bar color-coded by health (emerald when ≥25% left, amber when <25% left, rose/red when overspent < \$0).
- **Starter Seed Data *(Our Call)*:** On a fresh vault (not when joining an existing household), pre-populate editable starter envelopes so the app is immediately usable:
  - *Household:* Groceries, Dining Out, Utilities, Housing, Transportation, Fun/Misc, Emergency Fund (`goal`).
  - *Dental:* Checkups & Cleanings, Treatments & Procedures, Supplies & Care, Insurance / Copays, Dental Reserve (`goal`).
  *(Users can add, rename, reorder, archive, or delete any envelope.)*

### 5.2 Unallocated & Fill Envelopes
- **Unallocated Balance *(Our Call — Goodbudget Invariant)*:** Computed per book as:
  `sum(openingBalanceCents of asset accounts: checking, savings, cash, other) + sum(income to Unallocated) - sum(envelope fills) + sum(envelope-to-Unallocated transfers) + sum(reconciliation adjustments to Unallocated)`.
  - Opening balances of asset accounts fund Unallocated immediately on setup without inflating the Income vs. Spending report.
  - `credit` account opening balances represent starting debt and do **not** add to Unallocated.
- **Fill Envelopes Flow:**
  - Mode 1: **Add** specified amounts on top of current envelope balances.
  - Mode 2: **Set** each envelope balance to its budgeted amount.
  - Quick action: **"Fill All to Budget"** auto-populates every regular (and debt payment) envelope's budgeted amount.
  - Shows live remaining Unallocated balance before confirming.
  - Creates a single `fill` transaction record (with split allocations per envelope) so fills appear cleanly in history and sync atomically.

### 5.3 Transactions
- **Supported Kinds:**
  - `expense`: Deducts from an envelope (or multiple envelopes via splits) and from an account.
  - `income`: Credits an account and credits Unallocated (or directly to a chosen envelope).
  - `envelope_transfer`: Moves balance between two envelopes (or between an envelope and Unallocated) within the same book; no account balance change.
  - `account_transfer`: Moves money between two accounts (e.g., Checking → Credit Card payment for expenses already budgeted in envelopes); no envelope balance change.
  - `debt_payment`: Pays down a `debt` envelope from a paying account (`accountId`), deducting from the `debt` envelope's budgeted cash, reducing `remainingDebtCents`, and (if `toAccountId` / `linkedAccountId` is set) crediting that `credit` account. *(Our Call)*
  - `fill`: Moves money from Unallocated into one or more envelopes.
- **Split Transactions:** Any `expense` or `income` can be split across 2+ envelopes. UI enforces that split line amounts sum exactly to the transaction total (live "Remaining to allocate" indicator).
- **Fields:** `id` (UUID), `book`, `kind`, `date` (YYYY-MM-DD), `payee`, `amountCents` (positive integer), `accountId`, `toAccountId?`, `splits: Array<{ envelopeId: string | 'unallocated'; amountCents: number }>`, `notes`, `cleared: boolean`, `scheduledSourceKey?` (for idempotent recurring posts).

### 5.4 Accounts & Reconciliation
- **Account Types:** `checking`, `savings`, `credit`, `cash`, `other`.
- **Balances:**
  - Current Balance = `openingBalanceCents + sum(transactions affecting account)`.
  - Cleared Balance = `openingBalanceCents + sum(cleared transactions affecting account)`.
  - Credit card accounts store owed balance as a negative number (e.g., `-50000` for \$500 owed) so spending reduces net worth and payments/transfers increase it back toward `0`.
- **Reconcile Flow:** User enters their bank/card statement balance, toggles `cleared` on matching transactions, sees live difference (`Statement - Cleared`), and can optionally create a reconciliation adjustment transaction (`income` or `expense` against Unallocated) to close any gap.

### 5.5 Scheduled / Recurring Transactions & Fills
- **Frequencies:** `weekly`, `biweekly`, `monthly`, `yearly`.
- **Deterministic Auto-Posting *(Critical for P2P Sync)*:**
  - On app load (and via manual "Post Due Now"), any scheduled item with `nextDueDate <= today` generates a transaction with a **deterministic UUID/ID** derived from `scheduledItem.id + ":" + dueDate` and advances `nextDueDate`.
  - Because both phones derive the exact same transaction ID for a given scheduled occurrence, if both phones open the app offline on the 1st of the month and later sync, the CRDT merges them into **one** transaction instead of creating duplicates.

### 5.6 Reports & Export
- **Spending by Envelope:** Interactive breakdown (chart + sorted list with % of total) for selectable month or date range.
- **Income vs. Spending:** Monthly bar comparison (last 6–12 months) showing net surplus/deficit.
- **Goal & Debt Progress:** Visual progress cards for all `goal` and `debt` envelopes.
- **CSV Export:** Exports filtered or full transactions for the active book (`dental-expenses-YYYY-MM-DD.csv` or `household-expenses-YYYY-MM-DD.csv`).

---

## 6. Sync, Security & Data Architecture

### 6.1 Local-First Storage & CRDT Merge Model
- **Storage:** IndexedDB (via `idb`) storing normalized collections: `envelopes`, `accounts`, `transactions`, `scheduledItems`, `settings`.
- **Sync Metadata on Every Record:**
  ```ts
  interface SyncMeta {
    id: string;           // UUID v4 (or deterministic key for scheduled posts)
    updatedAt: number;    // Hybrid Logical Clock / monotonic ms timestamp
    deviceId: string;     // Stable random UUID per browser/phone install
    deleted: boolean;     // Soft-delete tombstone so deletes sync reliably
  }
  ```
- **Conflict Resolution (LWW-Element-Set):**
  - When merging an incoming record `B` with local record `A` of the same `id`: keep whichever has the higher `updatedAt`; break exact ties deterministically by lexicographical `deviceId`.
  - Deletes set `deleted = true` and bump `updatedAt` (never hard-delete), ensuring deletions propagate to the other phone.
  - All balances (envelope remaining, unallocated, account current/cleared) are **derived from the ledger** (opening balances + non-deleted transactions), so balances can never drift out of sync between phones.

### 6.2 End-to-End Encryption
- **Household Credentials:** A randomly generated `roomId` (e.g., 16-char base32) and `passphrase` (e.g., 24-char random secret or user-chosen passphrase).
- **Key Derivation:** `PBKDF2` (SHA-256, 100,000 iterations) derives an `AES-GCM` 256-bit key from `passphrase` + `roomId` as salt.
- **Wire & File Format:** Every sync message and exported `.sync.json` file contains `{ version: 1, roomId, iv, ciphertext }` — zero plaintext financial data is ever sent over signaling/relays or stored in shared sync files.

### 6.3 Live P2P Sync + Offline Snapshot Fallback
- **Live P2P (WebRTC):** Uses `trystero` (serverless WebRTC over public signaling relays, zero backend hosting). Room topic is `SHA-256("dental-expense-v1:" + roomId + ":" + passphrase)` so peers discover each other without leaking the room secret.
  - On peer connect: exchange `{ manifest: Record<id, updatedAt> }` → send only missing/newer records (delta sync) → apply LWW merge → persist to IndexedDB & re-render UI.
  - On local write while peer is connected: broadcast encrypted delta immediately.
- **Pairing UX:**
  - Phone A clicks **Create / Show Household Pairing** → renders a **QR Code** (encoding `roomId` + `passphrase`) + a one-tap **Copy Pairing Code** button.
  - Phone B clicks **Join Household** → scans QR code via camera (or pastes pairing code) → connects and merges full state.
- **Offline Fallback (Share / Import Snapshot):**
  - **Share Sync File:** Encrypts current state into `budget-sync-YYYY-MM-DD.sync.json` and invokes `navigator.share({ files })` (native iOS AirDrop/Messages / Android Share sheet) with download fallback.
  - **Import Sync File:** Decrypts with household passphrase and runs the exact same LWW CRDT merge (safe for syncing two phones).
- **JSON Backup / Restore *(Our Call)*:**
  - **Export JSON Backup:** Downloads a full plaintext backup of both books for personal archiving.
  - **Restore JSON Backup:** Performs a **Fresh Vault Restore** (replaces local IndexedDB state with the backup and generates a new `roomId`, unpairing from the old room) with a clear warning that the second phone should re-pair via QR/code to match. This prevents older backups from being overwritten on the next LWW sync.

---

## 7. Tech Stack & Deployment *(Our Call)*

- **Frontend:** React 19 + TypeScript + Vite
- **Styling:** Tailwind CSS v4 (mobile-first responsive layout, clean modern light/dark-ready palette inspired by Goodbudget's clarity)
- **Icons & Charts:** `lucide-react` for icons, lightweight SVG charts (zero bloat, fast mobile load)
- **PWA / Offline:** `vite-plugin-pwa` (Workbox precaching, Web App Manifest, iOS apple-touch-icon & standalone display mode)
- **Persistence:** `idb` (thin typed wrapper over IndexedDB)
- **P2P Sync & QR:** `trystero` (serverless WebRTC), `qrcode` (QR generation), `jsqr` or BarcodeDetector + manual paste fallback (QR scanning)
- **Testing:** Vitest + React Testing Library (TDD for ledger math, CRDT merge, encryption, deterministic scheduled posting, and core UI flows)
- **Deployment:** GitHub Actions workflow (`.github/workflows/deploy.yml`) building with Vite (`base: '/dental-expense/'`) and deploying to **GitHub Pages** automatically on push to `main`.

---

## 8. Left to the Builder

- Exact component file layout and CSS styling details (visual polish, animations, spacing).
- Exact Workbox caching rules and PWA icon artwork generation.
- Pagination/virtualization thresholds if transaction history grows into thousands of rows.
- Exact toast/banner copy for sync states and validation messages.
