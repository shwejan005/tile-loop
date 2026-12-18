// Exact decimal arithmetic for money and quantities. Floating point is never used
// for a price or a carton count: 50 tiles at a 10% reserve is 55, not the 56 that
// Math.ceil(50 * (1 + 10 / 100)) returns.

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/** A decimal value as an exact fraction: numerator / denominator, denominator a power of ten. */
export function parseDecimal(value) {
  const text = typeof value === "number" ? numberToPlainString(value) : String(value ?? "").trim();
  const match = DECIMAL.exec(text);
  if (!match) throw new TypeError(`"${text}" is not a plain decimal number.`);
  const [, sign, whole, fraction = ""] = match;
  const numerator = BigInt(`${whole}${fraction}`) * (sign ? -1n : 1n);
  return { numerator, denominator: 10n ** BigInt(fraction.length) };
}

function numberToPlainString(value) {
  if (!Number.isFinite(value)) throw new TypeError("A finite number is required.");
  const text = String(value);
  if (/e/i.test(text)) throw new TypeError(`${text} is written in exponent form; pass a decimal string instead.`);
  return text;
}

export function fraction(numerator, denominator = 1n) {
  if (denominator === 0n) throw new RangeError("Division by zero.");
  return denominator < 0n ? { numerator: -numerator, denominator: -denominator } : { numerator, denominator };
}

export function multiply(...values) {
  return values.reduce((acc, value) => {
    const v = toFraction(value);
    return { numerator: acc.numerator * v.numerator, denominator: acc.denominator * v.denominator };
  }, { numerator: 1n, denominator: 1n });
}

export function add(a, b) {
  const x = toFraction(a);
  const y = toFraction(b);
  return { numerator: x.numerator * y.denominator + y.numerator * x.denominator, denominator: x.denominator * y.denominator };
}

export function divide(a, b) {
  const x = toFraction(a);
  const y = toFraction(b);
  return fraction(x.numerator * y.denominator, x.denominator * y.numerator);
}

export function toFraction(value) {
  if (typeof value === "bigint") return { numerator: value, denominator: 1n };
  if (value && typeof value === "object" && "numerator" in value) return value;
  return parseDecimal(value);
}

/** Round to a whole number, halves away from zero ("half up" for the positive amounts used here). */
export function roundHalfUp(value) {
  const { numerator, denominator } = toFraction(value);
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const rounded = (2n * abs + denominator) / (2n * denominator);
  return negative ? -rounded : rounded;
}

export function ceilDiv(numerator, denominator) {
  const x = toFraction(numerator);
  const y = toFraction(denominator);
  const quotient = divide(x, y);
  const whole = quotient.numerator / quotient.denominator;
  return quotient.numerator % quotient.denominator === 0n || quotient.numerator < 0n ? whole : whole + 1n;
}

export function compare(a, b) {
  const x = toFraction(a);
  const y = toFraction(b);
  const left = x.numerator * y.denominator;
  const right = y.numerator * x.denominator;
  return left < right ? -1 : left > right ? 1 : 0;
}

export function toNumber(value) {
  const { numerator, denominator } = toFraction(value);
  return Number(numerator) / Number(denominator);
}
