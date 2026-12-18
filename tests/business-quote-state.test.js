import assert from "node:assert/strict";
import test from "node:test";
import { evaluateQuoteLink, QUOTE_TRANSITIONS, transitionQuote, TransitionRejected } from "../lib/business/quote-state.js";
import { createLinkToken, hashLinkToken, isPlausibleToken } from "../lib/business/tokens.js";
import { normalizeWhatsappNumber, whatsappLink } from "../lib/business/phone.js";

const before = new Date("2026-12-01T10:00:00Z");
const after = new Date("2026-12-20T10:00:00Z");
const validUntil = "2026-12-10T10:00:00Z";

test("sending a draft freezes the version and starts the validity clock", () => {
  const result = transitionQuote("draft", "send", "seller");
  assert.equal(result.to, "sent");
  assert.deepEqual(result.effects, ["freeze_version", "point_link_at_version", "start_validity_clock"]);
});

test("Phase 1 acceptance records intent and creates no order; Phase 2 adds an order request", () => {
  const phase1 = transitionQuote("sent", "accept", "customer", { now: before, validUntil });
  assert.equal(phase1.to, "accepted");
  assert.ok(phase1.effects.includes("record_acceptance_intent"));
  assert.ok(!phase1.effects.some((effect) => effect.includes("order")));
  assert.ok(transitionQuote("sent", "accept", "customer", { phase: 2, now: before, validUntil }).effects.includes("create_order_request"));
});

test("an expired quote cannot be accepted, declined or answered", () => {
  for (const event of ["accept", "decline", "request_changes"]) {
    assert.throws(() => transitionQuote("sent", event, "customer", { now: after, validUntil }), (error) => error instanceof TransitionRejected && error.code === "expired");
  }
});

test("accepting twice is rejected, so it can be recorded only once", () => {
  assert.throws(() => transitionQuote("accepted", "accept", "customer"), /cannot/);
});

test("transitions that are not listed are rejected, as are the wrong actor", () => {
  assert.throws(() => transitionQuote("accepted", "revise", "seller"), TransitionRejected);
  assert.throws(() => transitionQuote("withdrawn", "accept", "customer"), TransitionRejected);
  assert.throws(() => transitionQuote("superseded", "accept", "customer"), TransitionRejected);
  assert.throws(() => transitionQuote("draft", "accept", "customer"), TransitionRejected);
  assert.throws(() => transitionQuote("sent", "accept", "seller"), (error) => error.code === "wrong-actor");
  assert.throws(() => transitionQuote("sent", "send", "seller"), TransitionRejected);
});

test("a revision supersedes the old version and a withdrawal revokes links", () => {
  assert.equal(transitionQuote("changes_requested", "revise", "seller").to, "superseded");
  assert.equal(transitionQuote("sent", "revise", "seller").to, "superseded");
  assert.ok(transitionQuote("sent", "withdraw", "seller").effects.includes("revoke_links"));
  assert.ok(transitionQuote("draft", "withdraw", "seller").effects.includes("revoke_links"));
});

test("a quote expires only after its validity date, and an expired quote can be refreshed", () => {
  assert.throws(() => transitionQuote("sent", "expire", "system", { now: before, validUntil }), (error) => error.code === "not-yet-expired");
  assert.equal(transitionQuote("sent", "expire", "system", { now: after, validUntil }).to, "expired");
  assert.ok(transitionQuote("expired", "request_refresh", "customer").effects.includes("create_new_draft_version"));
});

test("every listed transition has a known state on both ends", () => {
  const states = new Set(["draft", "sent", "changes_requested", "superseded", "accepted", "declined", "expired", "withdrawn"]);
  for (const rule of QUOTE_TRANSITIONS) assert.ok(states.has(rule.from) && states.has(rule.to));
});

test("an old link shows a banner and a button to the latest version, never the offer as current", () => {
  const old = evaluateQuoteLink({ state: "superseded", isLatest: false });
  assert.equal(old.mode, "outdated");
  assert.equal(old.canAnswer, false);
  assert.equal(old.showLatestButton, true);
  assert.equal(evaluateQuoteLink({ state: "sent", isLatest: false }).canAnswer, false);
});

test("link states: current, expired, withdrawn, revoked", () => {
  assert.deepEqual(evaluateQuoteLink({ state: "sent", validUntil, now: before }), { visible: true, mode: "current", canAnswer: true, banner: null });
  assert.equal(evaluateQuoteLink({ state: "sent", validUntil, now: after }).mode, "expired");
  assert.equal(evaluateQuoteLink({ state: "withdrawn" }).canAnswer, false);
  assert.deepEqual(evaluateQuoteLink({ state: "sent", linkRevoked: true }), { visible: false, reason: "link-unavailable" });
  assert.deepEqual(evaluateQuoteLink({ state: "sent", linkExpired: true }), { visible: false, reason: "link-unavailable" });
  assert.equal(evaluateQuoteLink({ state: "draft" }).visible, false);
});

test("link tokens are random, hashed for storage and validated by shape", () => {
  const a = createLinkToken();
  const b = createLinkToken();
  assert.notEqual(a.token, b.token);
  assert.equal(a.tokenHash, hashLinkToken(a.token));
  assert.match(a.tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(isPlausibleToken(a.token), true);
  assert.equal(isPlausibleToken("short"), false);
  assert.equal(isPlausibleToken(`${a.token}x`), false);
});

test("WhatsApp numbers: UAE mobile formats normalise, others need a country code", () => {
  for (const input of ["050 123 4567", "0501234567", "501234567", "+971 50 123 4567", "00971501234567", "971501234567"]) {
    assert.equal(normalizeWhatsappNumber(input).e164, "+971501234567", input);
  }
  assert.equal(normalizeWhatsappNumber("+44 7700 900123").e164, "+447700900123");
  assert.equal(normalizeWhatsappNumber("04 123 4567").ok, false, "a UAE landline is not a WhatsApp mobile");
  assert.equal(normalizeWhatsappNumber("abc").ok, false);
  assert.equal(normalizeWhatsappNumber("").ok, false);
  assert.equal(whatsappLink("971501234567", "Hi & bye"), "https://wa.me/971501234567?text=Hi%20%26%20bye");
});
