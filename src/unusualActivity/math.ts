const bits = new DataView(new ArrayBuffer(8));
export function round(value: number, digits: number): number {
  if (!value || !Number.isFinite(value)) return value;
  bits.setFloat64(0, Math.abs(value));
  const high = bits.getUint32(0), low = bits.getUint32(4);
  const e = (high >>> 20) & 0x7ff;
  let n = (BigInt(high & 0xfffff) << 32n) | BigInt(low);
  if (e) n |= 1n << 52n;
  const exponent = e ? e - 1023 - 52 : -1074;
  n *= 10n ** BigInt(digits);
  let d = 1n;
  if (exponent >= 0) n <<= BigInt(exponent); else d <<= BigInt(-exponent);
  let q = n / d;
  const twice = n % d * 2n;
  if (twice > d || (twice === d && q % 2n !== 0n)) q++;
  return (value < 0 ? -1 : 1) * Number(q) / 10 ** digits;
}
type Fraction = { n: bigint; d: bigint };
function fraction(value: number): Fraction {
  if (!Number.isFinite(value)) throw new Error("Non-finite price");
  const [coefficient, exponentText] = String(value).toLowerCase().split("e");
  const [integer, decimals = ""] = coefficient.split(".");
  let n = BigInt(integer + decimals), d = 1n;
  const places = decimals.length - Number(exponentText || 0);
  if (places >= 0) d = 10n ** BigInt(places); else n *= 10n ** BigInt(-places);
  return { n, d };
}
export function triggerPrice(stockBase: number, indexNow: number, indexBase: number,
  threshold: number, direction: number): { theoretical: number | null; price: number | null } {
  const s = fraction(stockBase), i = fraction(indexNow), b = fraction(indexBase), t = fraction(threshold);
  const rn = i.n * b.d, rd = i.d * b.n;
  const n = s.n * (rn * t.d * 100n + BigInt(direction) * t.n * rd);
  const d = s.d * rd * t.d * 100n;
  if (n <= 0n || d <= 0n) return { theoretical: null, price: null };
  const centsN = n * 100n;
  const cents = direction > 0 ? (centsN + d - 1n) / d : centsN / d;
  return { theoretical: Number(n) / Number(d), price: cents > 0n ? Number(cents) / 100 : null };
}
export function dailyLimit(close: number, rate: number, direction: number): number {
  const s = fraction(close), r = fraction(rate);
  const n = s.n * (100n * r.d + BigInt(direction) * r.n) * 100n;
  const d = s.d * 100n * r.d;
  const cents = (n * 2n + d) / (2n * d); // exchange half-up rounding to one cent
  return Math.max(0.01, Number(cents) / 100);
}

export function thresholdDirection(stockEnd: number, stockBase: number, indexEnd: number,
  indexBase: number, threshold: number): number {
  const value = (stockEnd / stockBase - indexEnd / indexBase) * 100;
  if (Math.abs(Math.abs(value) - threshold) > 1e-9) {
    return Math.abs(value) > threshold ? (value > 0 ? 1 : -1) : 0;
  }
  // Decimal inputs exactly on the rule line must not be missed by binary64.
  const s = fraction(stockEnd), b = fraction(stockBase), i = fraction(indexEnd), j = fraction(indexBase);
  const t = fraction(threshold);
  const sn = s.n * b.d, sd = s.d * b.n, rn = i.n * j.d, rd = i.d * j.n;
  const n = (sn * rd - rn * sd) * t.d * 100n;
  const bound = t.n * sd * rd;
  return n >= bound ? 1 : n <= -bound ? -1 : 0;
}

