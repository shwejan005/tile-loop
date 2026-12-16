// Display units for length inputs. The planner, saved plans and exports keep
// millimetres; these helpers only convert what the person types and sees.

// decimals: enough that showing a value and reading it back keeps 0.01 mm.
export const LENGTH_UNITS = {
  mm: { label: "mm", mm: 1, decimals: 2 },
  cm: { label: "cm", mm: 10, decimals: 4 },
  m: { label: "m", mm: 1000, decimals: 6 },
  in: { label: "in", mm: 25.4, decimals: 4 },
  ft: { label: "ft", mm: 304.8, decimals: 5 },
};

export const DEFAULT_LENGTH_UNIT = "mm";

export function isLengthUnit(unit) {
  return Object.hasOwn(LENGTH_UNITS, unit);
}

const roundTo = (value, decimals) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/**
 * Parse a typed length into millimetres, rounded to 0.01 mm (the planner's
 * precision). Accepts plain numbers in `unit`, a trailing unit ("3.2 m"), and
 * feet-and-inches forms such as 12' 6", 12ft 6in or 12' 6-1/2".
 * Returns null for empty or unreadable input.
 */
export function parseLength(text, unit = DEFAULT_LENGTH_UNIT) {
  const value = String(text ?? "").trim().toLowerCase().replace(/,/g, ".").replace(/[″”]/g, '"').replace(/[′’]/g, "'");
  if (!value) return null;
  const number = String.raw`(\d+(?:\.\d*)?|\.\d+)`;
  const fraction = String.raw`(?:[\s-]+(\d+)\/(\d+))?`;

  const feetInches = value.match(new RegExp(`^${number}\\s*(?:'|ft|feet|foot)\\s*(?:${number}${fraction}\\s*(?:"|in|inch|inches)?)?$`));
  if (feetInches) {
    const [, feet, inches = "0", numerator, denominator] = feetInches;
    const fractionalInches = numerator ? Number(numerator) / Number(denominator) : 0;
    if (!Number.isFinite(fractionalInches)) return null;
    return roundTo((Number(feet) * 12 + Number(inches) + fractionalInches) * 25.4, 2);
  }

  const withUnit = value.match(new RegExp(`^${number}${fraction}\\s*(mm|cm|m|in|inch|inches|"|ft|')?$`));
  if (!withUnit) return null;
  const [, amount, numerator, denominator, suffix] = withUnit;
  const suffixUnit = { inch: "in", inches: "in", '"': "in", "'": "ft" }[suffix] || suffix || unit;
  if (!isLengthUnit(suffixUnit)) return null;
  const fractional = numerator ? Number(numerator) / Number(denominator) : 0;
  if (!Number.isFinite(fractional)) return null;
  return roundTo((Number(amount) + fractional) * LENGTH_UNITS[suffixUnit].mm, 2);
}

/** Millimetres shown in `unit`, as a plain string for an input value. */
export function mmToUnitText(mm, unit = DEFAULT_LENGTH_UNIT) {
  if (mm === "" || mm == null || !Number.isFinite(Number(mm))) return "";
  const spec = LENGTH_UNITS[unit] || LENGTH_UNITS.mm;
  return String(roundTo(Number(mm) / spec.mm, spec.decimals));
}

/** A readable length such as "4.87 m" or "16 ft 0 in". */
export function formatLength(mm, unit = DEFAULT_LENGTH_UNIT) {
  if (!Number.isFinite(Number(mm))) return "—";
  if (unit === "ft") {
    const totalInches = roundTo(Number(mm) / 25.4, 2);
    const feet = Math.floor(totalInches / 12);
    return `${feet} ft ${roundTo(totalInches - feet * 12, 2)} in`;
  }
  const spec = LENGTH_UNITS[unit] || LENGTH_UNITS.mm;
  return `${roundTo(Number(mm) / spec.mm, Math.min(spec.decimals, 3))} ${spec.label}`;
}
