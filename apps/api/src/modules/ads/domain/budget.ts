/**
 * Meta takes budgets in the currency's smallest unit. Most currencies have an offset of 100 (₹1,000 a day is
 * 100000 paise); these eleven have an offset of 1 (Meta's currencies page, read 2026-12-21).
 */
const OFFSET_ONE_CURRENCIES = new Set([
  'CLP',
  'COP',
  'CRC',
  'HUF',
  'ISK',
  'IDR',
  'JPY',
  'KRW',
  'PYG',
  'TWD',
  'VND',
]);

export function currencyOffset(currency: string): 1 | 100 {
  return OFFSET_ONE_CURRENCIES.has(currency.toUpperCase()) ? 1 : 100;
}

/** ₹1,000 -> 100000 for an INR account. */
export function toMinorUnits(amount: number, currency: string): number {
  return Math.round(amount * currencyOffset(currency));
}

/** 100000 -> 1000 for an INR account; null for a missing or unreadable value. */
export function fromMinorUnits(
  minor: number | string | null | undefined,
  currency: string,
): number | null {
  if (minor === null || minor === undefined || minor === '') return null;
  const value = Number(minor);
  if (!Number.isFinite(value)) return null;
  return value / currencyOffset(currency);
}
