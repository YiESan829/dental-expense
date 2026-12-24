# Dental & Household Envelope Budget PWA

An offline-first, mobile-first **Goodbudget-style** envelope budgeting app with **separate Household and Dental tabs** and **zero-hosting encrypted phone-to-phone sync**.

## Download Android App (APK)

- **[Download dental-household-budget.apk](./apk/dental-household-budget.apk?raw=true)** (4.0 MB)

To install on Android:
1. Tap the link above on your Android phone to download `dental-household-budget.apk`.
2. Open the downloaded file and tap **Install** (allow *"Install unknown apps"* if prompted).
3. Open **Dental & Household Budget**, switch between **Household** and **Dental** at the top, and pair a second phone under **More → Create Household Pairing**.

## Features
- **Separate Household & Dental Tabs:** Switch between Household and Dental books at the top of the app so envelopes, accounts, transactions, scheduled items, and reports stay cleanly separated (with an optional Combined view in Reports).
- **Goodbudget Envelope Budgeting:** Regular, Annual/Goal, and Debt Payoff envelopes with color-coded progress bars, Unallocated balance, and one-tap **Fill All to Budget**.
- **Full Transaction Support:** Expenses, Income, Envelope Transfers, Account Transfers, Debt Payments, and **Split Transactions** across multiple envelopes.
- **Accounts & Reconciliation:** Checking, Savings, Credit Card, and Cash accounts with Cleared vs. Current balances and a Reconcile flow.
- **Scheduled / Recurring Items:** Auto-posts due bills/fills with deterministic IDs so two offline phones never create duplicates.
- **Reports & CSV Export:** Spending by Envelope, 6-month Income vs. Spending chart, Goals & Debt progress, and per-tab CSV export.
- **Zero-Hosting Multi-Phone Sync:** End-to-end encrypted (`PBKDF2` + `AES-GCM`) CRDT sync over serverless WebRTC (`trystero`) with QR/code pairing, plus a one-tap **Share/Import Encrypted Sync File** fallback (AirDrop, Messages, WhatsApp).

## Install on Your Phones (Zero Hosting)
1. In GitHub repo **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Open `https://yiesan829.github.io/dental-expense/` in Safari (iOS) or Chrome (Android) and tap **Add to Home Screen**.
3. On Phone 1, go to **More → Create Household Pairing** to show your QR / pairing code.
4. On Phone 2, go to **More → Join Existing Phone** and paste the pairing code. Both phones now sync encrypted updates directly!

## Local Development
```bash
npm install
npm test
npm run dev
```