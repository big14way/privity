import { formatUnits, parseUnits } from 'viem';

/** Stock and dollar amounts both have 6 decimals; the price has 8. */
export const UNIT = 1_000_000n;
export const PRICE_UNIT = 100_000_000n;
export const BPS = 10_000n;

export const ZERO_HANDLE = `0x${'0'.repeat(64)}` as const;
export const isZeroHandle = (h?: string) => !h || /^0x0*$/.test(h);

export function amount(value: bigint | undefined, digits = 2): string {
  if (value === undefined) return '—';
  const n = Number(formatUnits(value, 6));
  return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

export function dollars(value: bigint | undefined): string {
  if (value === undefined) return '—';
  const n = Number(formatUnits(value, 6));
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
}

export function price(value: bigint | undefined): string {
  if (value === undefined) return '—';
  const n = Number(formatUnits(value, 8));
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
}

export function percent(bps: bigint | number | undefined, digits = 0): string {
  if (bps === undefined) return '—';
  return `${(Number(bps) / 100).toFixed(digits)}%`;
}

export function parseAmount(text: string): bigint | undefined {
  const clean = text.replace(/,/g, '').trim();
  if (!/^\d*\.?\d{0,6}$/.test(clean) || clean === '' || clean === '.') return undefined;
  try {
    return parseUnits(clean, 6);
  } catch {
    return undefined;
  }
}

/** A stored amount brought up to date with interest: amount x index now / index it was stored at. */
export function withInterest(stored: bigint | undefined, indexNow: bigint | undefined, indexThen: bigint | undefined) {
  if (stored === undefined) return undefined;
  if (!indexNow || !indexThen || indexNow <= indexThen) return stored;
  return (stored * indexNow) / indexThen;
}

/** Dollars to six places, for watching interest arrive. */
export function exactDollars(value: bigint | undefined): string {
  if (value === undefined) return '—';
  const n = Number(formatUnits(value, 6));
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 6 });
}

export const short = (hex: string, lead = 6, tail = 4) => `${hex.slice(0, lead)}…${hex.slice(-tail)}`;

/** Dollar value of `shares` at `price`, in dollar units (6 decimals). */
export const valueOf = (shares: bigint, sharePrice: bigint) => (shares * sharePrice) / PRICE_UNIT;

/** Debt as a share of collateral value, in hundredths of a percent. */
export function ltvBps(debt: bigint, shares: bigint, sharePrice: bigint): bigint | undefined {
  const value = valueOf(shares, sharePrice);
  if (value === 0n) return debt === 0n ? 0n : undefined;
  return (debt * BPS) / value;
}

/** The share price at which the loan crosses the liquidation limit (8 decimals). */
export function liquidationPrice(debt: bigint, shares: bigint, liquidationLtvBps: bigint): bigint | undefined {
  if (shares === 0n || debt === 0n) return undefined;
  return (debt * PRICE_UNIT * BPS) / (shares * liquidationLtvBps);
}

/** "1 tenth", "3 tenths". */
export function tenths(n: number | bigint): string {
  return Number(n) === 1 ? '1 tenth' : `${Number(n)} tenths`;
}

/** "1 tenth of the pool is lent out", "3 tenths of the pool are lent out". */
export function tenthsLentOut(n: number | bigint): string {
  return `${tenths(n)} of the pool ${Number(n) === 1 ? 'is' : 'are'} lent out`;
}
