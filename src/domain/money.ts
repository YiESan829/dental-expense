/**
 * Parses a user-entered currency string (e.g. "$1,234.56", "19.99", "0.10")
 * into exact non-negative integer cents without floating-point drift.
 * Returns null if the input is empty, negative, or malformed.
 */
export function parseCents(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Reject negative signs explicitly
  if (trimmed.includes('-')) return null;

  // Strip optional leading currency symbol and thousands commas
  const cleaned = trimmed.replace(/^[$€£¥]/, '').replace(/,/g, '').trim();
  if (!cleaned) return null;

  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;

  const dollars = Number.parseInt(match[1], 10);
  const fracRaw = match[2] ?? '';
  const cents =
    fracRaw.length === 0
      ? 0
      : fracRaw.length === 1
        ? Number.parseInt(fracRaw, 10) * 10
        : Number.parseInt(fracRaw, 10);

  if (!Number.isSafeInteger(dollars * 100 + cents)) return null;
  return dollars * 100 + cents;
}

/**
 * Parses a signed currency string (allowing optional leading "-") into exact integer cents.
 * Used for account opening balances and statement balances (e.g. credit cards).
 */
export function parseSignedCents(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const isNegative = trimmed.startsWith('-');
  const unsigned = isNegative ? trimmed.slice(1).trim() : trimmed;
  const absCents = parseCents(unsigned);
  if (absCents === null) return null;
  return isNegative && absCents > 0 ? -absCents : absCents;
}

/**
 * Formats integer cents as a localized currency string (default USD).
 */
export function formatCents(cents: number, currency = 'USD'): string {
  const isNeg = cents < 0;
  const abs = Math.abs(cents);
  const amount = abs / 100;
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return isNeg ? `-${formatted}` : formatted;
}

/**
 * Converts integer cents to a plain editable decimal string ("19.99").
 */
export function centsToInput(cents: number): string {
  const isNeg = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const base = `${dollars}.${rem.toString().padStart(2, '0')}`;
  return isNeg ? `-${base}` : base;
}
