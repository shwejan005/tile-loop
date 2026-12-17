import { createHash, randomBytes } from "node:crypto";

/** A random link token. Only the hash is ever stored. */
export function createLinkToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashLinkToken(token) };
}

export function hashLinkToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

export function isPlausibleToken(token) {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}
