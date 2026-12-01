/**
 * Money is whole grosze (1 zł = 100 gr) in integers everywhere: stored, sent and added up. Nothing is added in floating point.
 * A share of an amount (a price times a quantity, a spread by hectares) is worked out exactly in BigInt and rounded to the
 * grosz once, half away from zero, by the functions below.
 */

/** "1 234,56", "1234.5", "12 zł" -> grosze; null when it is not an amount with at most two decimals. */
export function parseMoney(text: string): number | null {
  const value = text
    .trim()
    .replace(/(zł|pln)$/i, "")
    .replace(/[\s\u00a0]/g, "")
    .replace(",", ".");
  const m = /^(-?)(\d{1,12})(?:\.(\d{0,2}))?$/.exec(value);
  if (!m) return null;
  const grosze = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return m[1] && grosze ? -grosze : grosze;
}

/** Grosze as a plain decimal for inputs: 123456 -> "1234.56". */
export const moneyInput = (grosze: number) => `${grosze < 0 ? "-" : ""}${Math.floor(Math.abs(grosze) / 100)}.${String(Math.abs(grosze) % 100).padStart(2, "0")}`;

/** A non-negative quantity as an exact integer in millionths, times an integer factor. Quantities carry at most 6 decimals. */
export const scaled = (quantity: number, factor = 1) => BigInt(Math.round(quantity * 1e6)) * BigInt(factor);

/** a × num / den, rounded half away from zero. */
export function mulDiv(a: bigint, num: bigint, den: bigint): bigint {
  if (den === 0n) throw new Error("Division by zero");
  const negative = a < 0n !== num < 0n !== den < 0n;
  const abs = (x: bigint) => (x < 0n ? -x : x);
  const q = (2n * abs(a) * abs(num) + abs(den)) / (2n * abs(den));
  return negative ? -q : q;
}

/** `amount` grosze times `num / den`, rounded to the grosz. */
export const share = (amount: number, num: bigint, den: bigint) => Number(mulDiv(BigInt(amount), num, den));

/**
 * Splits `total` grosze over `weights` (hectares, tonnes) so the parts add up to `total` exactly: each part is rounded
 * down, and the grosze left over go to the largest remainders (the first one wins a tie). Null when no weight is positive.
 */
export function allocate(total: number, weights: number[]): number[] | null {
  const w = weights.map((x) => (x > 0 ? scaled(x) : 0n));
  const sum = w.reduce((a, b) => a + b, 0n);
  if (sum === 0n) return null;
  const sign = total < 0 ? -1n : 1n;
  const t = BigInt(Math.abs(total));
  const base = w.map((x) => (t * x) / sum);
  const rem = w.map((x, i) => ({ i, r: (t * x) % sum }));
  let left = t - base.reduce((a, b) => a + b, 0n);
  rem.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of rem) {
    if (left === 0n) break;
    if (w[i] === 0n) continue;
    base[i]! += 1n;
    left -= 1n;
  }
  return base.map((x) => Number(x * sign));
}

/** Percent of a VAT rate code; 0 for exempt ("zw"), out of scope ("np") and unknown codes. "7rr" is the flat-rate farmer's 7%. */
export function vatPercent(rate: string | null | undefined) {
  const m = /^(\d{1,2})(rr)?$/.exec((rate ?? "").trim().toLowerCase());
  return m ? Number(m[1]) : 0;
}

/** Gross from net at a VAT rate, rounded to the grosz. */
export const grossOf = (net: number, rate: string | null | undefined) => share(net, BigInt(100 + vatPercent(rate)), 100n);

/** Net from gross at a VAT rate, rounded to the grosz. */
export const netOf = (gross: number, rate: string | null | undefined) => share(gross, 100n, BigInt(100 + vatPercent(rate)));

/** Units that convert into each other, and each unit's size in the smallest one of its kind (ml, g). */
const unitSizes: Record<string, readonly [string, number]> = {
  ml: ["volume", 1],
  l: ["volume", 1000],
  g: ["mass", 1],
  kg: ["mass", 1000],
  dt: ["mass", 100_000],
  t: ["mass", 1_000_000],
  su: ["seed", 1],
  pcs: ["pieces", 1],
};

/** "volume", "mass", "seed" or "pieces": units of one kind convert into each other. */
export const unitKind = (unit: string) => unitSizes[unit]?.[0] ?? unit;

/** How many of the kind's smallest unit one `unit` is: kg -> 1000 (g), t -> 1 000 000, l -> 1000 (ml). */
export const unitSize = (unit: string) => unitSizes[unit]?.[1] ?? 1;

/** Whether quantities in `a` can be converted to `b`. */
export const sameUnitKind = (a: string, b: string) => unitKind(a) === unitKind(b);
