import { createHash } from "node:crypto";

/** Stable hash of the plan inputs: a changed room or product gives a new hash. Server only. */
export function hashPlan(plan) {
  return createHash("sha256").update(canonicalJson(plan)).digest("hex");
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
