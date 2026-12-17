import { REGION } from "./defaults.js";
import { parseDecimal, roundHalfUp, multiply } from "./decimal.js";

/** "96.50" or 96.5 to 9650 minor units. More decimals than the currency has is an error, never a silent round. */
export function toMinor(amount, exponent = REGION.currencyMinorUnitExponent) {
  const { numerator, denominator } = parseDecimal(amount);
  const scaled = numerator * 10n ** BigInt(exponent);
  if (scaled % denominator !== 0n) throw new RangeError(`${amount} has more than ${exponent} decimal places.`);
  return Number(scaled / denominator);
}

export function formatMoney(minor, currency = REGION.currency, exponent = REGION.currencyMinorUnitExponent) {
  if (!Number.isSafeInteger(minor)) throw new TypeError("Money is held as a whole number of minor units.");
  const negative = minor < 0;
  const digits = String(Math.abs(minor)).padStart(exponent + 1, "0");
  const whole = digits.slice(0, digits.length - exponent).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fractional = exponent > 0 ? `.${digits.slice(-exponent)}` : "";
  return `${negative ? "-" : ""}${currency} ${whole}${fractional}`;
}

/** Exact `minor × percent / 100`, rounded half up once. */
export function percentOfMinor(minor, percent) {
  return Number(roundHalfUp(multiply(BigInt(minor), percent, { numerator: 1n, denominator: 100n })));
}
