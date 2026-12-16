import { formatLength } from "./units.js";

// Per-field messages for the plan form, shown next to each input. The
// planner's validateForm stays the single gate for calculation; these rules
// mirror its numeric limits so the person sees which field to fix and how.

const LENGTH_FIELDS = {
  roomWidth: { label: "Room width", min: 300, max: 50000 },
  roomLength: { label: "Room length", min: 300, max: 50000 },
  tileWidth: { label: "Tile width", min: 50, max: 3000 },
  tileLength: { label: "Tile length", min: 50, max: 3000 },
};

const MM_FIELDS = {
  grout: { label: "Grout joint", min: 0, max: 30 },
  kerf: { label: "Saw kerf", min: 0, max: 10 },
};

const isBlank = (value) => value === "" || value == null || (typeof value === "string" && !value.trim());
const hasMoreThanTwoDecimals = (value) => Math.abs(Number(value) * 100 - Math.round(Number(value) * 100)) > 1e-7;

function rangeMessage(label, value, min, max, format) {
  if (isBlank(value)) return `Enter the ${label.toLowerCase()}.`;
  const number = Number(value);
  if (!Number.isFinite(number)) return `${label} must be a number.`;
  if (number < min || number > max) return `${label} must be between ${format(min)} and ${format(max)}. You entered ${format(number)}.`;
  return null;
}

/**
 * @param {object} form the planner form, lengths in millimetres
 * @param {string} unit the display unit for room and tile lengths
 * @returns {Record<string, string>} message per invalid field
 */
export function fieldErrors(form, unit = "mm") {
  const errors = {};
  if (!form || typeof form !== "object") return errors;
  const asLength = (mm) => formatLength(mm, unit);
  const asMm = (mm) => `${mm} mm`;

  for (const [field, rule] of Object.entries(LENGTH_FIELDS)) {
    if (field.startsWith("room") && form.roomGeometry) continue; // the outline editor owns these
    const message = rangeMessage(rule.label, form[field], rule.min, rule.max, asLength);
    if (message) errors[field] = message;
    else if (hasMoreThanTwoDecimals(form[field])) errors[field] = `${rule.label} is more precise than 0.01 mm. Round it.`;
  }
  for (const [field, rule] of Object.entries(MM_FIELDS)) {
    const message = rangeMessage(rule.label, form[field], rule.min, rule.max, asMm);
    if (message) errors[field] = message;
    else if (hasMoreThanTwoDecimals(form[field])) errors[field] = `${rule.label} supports at most two decimal places.`;
  }

  const reserve = Number(form.reserve);
  if (!Number.isFinite(reserve) || reserve < 0 || reserve > 20) errors.reserve = "Order buffer must be between 0% and 20%.";

  if (!isBlank(form.tilesPerCarton)) {
    const perCarton = Number(form.tilesPerCarton);
    if (!Number.isInteger(perCarton) || perCarton < 1 || perCarton > 1000) {
      errors.tilesPerCarton = "Tiles per carton must be a whole number from 1 to 1,000. Leave it blank if you don't know it.";
    }
  }

  const planId = String(form.planId ?? "").trim();
  if (!planId) errors.planId = "Add a plan label, such as UAE-01. Avoid client names or addresses.";
  else if (planId.length > 24) errors.planId = "Use 24 characters or fewer.";
  else if (/[\u0000-\u001f\u007f]/.test(planId)) errors.planId = "Remove control characters from the label.";

  return errors;
}

export const FIELD_LABELS = {
  planId: "Room plan ID",
  ...Object.fromEntries(Object.entries({ ...LENGTH_FIELDS, ...MM_FIELDS }).map(([field, rule]) => [field, rule.label])),
  reserve: "Order buffer",
  tilesPerCarton: "Tiles per carton",
};
