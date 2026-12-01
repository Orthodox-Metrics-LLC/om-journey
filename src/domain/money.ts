/** Exact conversions: no parseFloat, decimal multiplication, or silent rounding. */
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function safeNumber(value: bigint): number {
  if (value > MAX_SAFE || value < -MAX_SAFE) {
    throw new RangeError('Money exceeds the safe integer-cent range.');
  }
  return Number(value);
}

/** Accepts unsigned decimal magnitudes with zero, one, or two fractional digits. */
export function decimalToCents(value: string): number {
  if (typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value)) {
    throw new TypeError('Enter an unsigned decimal string with at most two decimal places.');
  }
  const [whole, fraction = ''] = value.split('.');
  return safeNumber(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')));
}

/** Supports negative net totals; persisted transaction amounts remain positive. */
export function centsToDecimal(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError('Cents must be a safe integer.');
  const value = BigInt(cents);
  const magnitude = value < 0n ? -value : value;
  return (value < 0n ? '-' : '') + String(magnitude / 100n) + '.' +
    String(magnitude % 100n).padStart(2, '0');
}

/** Detects total overflow even when each individual amount is safe. */
export function sumCents(values: Iterable<number>): number {
  let result = 0n;
  for (const value of values) {
    if (!Number.isSafeInteger(value)) throw new RangeError('Cents must be safe integers.');
    result += BigInt(value);
  }
  return safeNumber(result);
}

/** Locale-stable USD display without converting exact decimal strings through floating point. */
export function formatUsdCents(cents: number): string {
  const decimal = centsToDecimal(cents);
  const negative = decimal.startsWith('-');
  const [whole, fraction] = (negative ? decimal.slice(1) : decimal).split('.');
  return `${negative ? '−' : ''}$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}
