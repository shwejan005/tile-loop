// Quote version lifecycle (audit, "Commercial state machines"). Any transition not listed is rejected.
// Phase 1 has no order object: accepting a quote records intent and notifies the seller, nothing else.

export const QUOTE_STATES = Object.freeze(["draft", "sent", "changes_requested", "superseded", "accepted", "declined", "expired", "withdrawn"]);

export const QUOTE_TRANSITIONS = Object.freeze([
  { from: "draft", event: "send", actor: "seller", to: "sent", effects: ["freeze_version", "point_link_at_version", "start_validity_clock"] },
  { from: "sent", event: "request_changes", actor: "customer", to: "changes_requested", effects: ["notify_seller"] },
  { from: "changes_requested", event: "revise", actor: "seller", to: "superseded", effects: ["create_new_version_in_sent", "banner_on_old_link"] },
  { from: "sent", event: "revise", actor: "seller", to: "superseded", effects: ["create_new_version_in_sent", "banner_on_old_link"] },
  { from: "expired", event: "revise", actor: "seller", to: "superseded", effects: ["create_new_version_in_sent", "banner_on_old_link"] },
  { from: "sent", event: "accept", actor: "customer", to: "accepted", effects: ["record_acceptance_intent", "notify_seller"] },
  { from: "sent", event: "decline", actor: "customer", to: "declined", effects: [] },
  { from: "sent", event: "expire", actor: "system", to: "expired", effects: [] },
  { from: "expired", event: "request_refresh", actor: "customer", to: "expired", effects: ["create_new_draft_version", "notify_seller"] },
  { from: "draft", event: "withdraw", actor: "seller", to: "withdrawn", effects: ["revoke_links"] },
  { from: "sent", event: "withdraw", actor: "seller", to: "withdrawn", effects: ["revoke_links"] },
  { from: "changes_requested", event: "withdraw", actor: "seller", to: "withdrawn", effects: ["revoke_links"] },
]);

export class TransitionRejected extends Error {
  constructor(message, code) {
    super(message);
    this.name = "TransitionRejected";
    this.code = code;
  }
}

/** Phase 2 adds "create_order_request" to the accept transition. It is not available in Phase 1. */
export function transitionQuote(state, event, actor, { phase = 1, now = new Date(), validUntil = null } = {}) {
  const rule = QUOTE_TRANSITIONS.find((entry) => entry.from === state && entry.event === event);
  if (!rule) throw new TransitionRejected(`A quote version in state "${state}" cannot "${event}".`, "transition-not-listed");
  if (rule.actor !== actor) throw new TransitionRejected(`Only the ${rule.actor} can "${event}" a quote.`, "wrong-actor");
  if ((event === "accept" || event === "request_changes" || event === "decline") && validUntil && new Date(now) > new Date(validUntil)) {
    throw new TransitionRejected("This quote has expired and cannot be answered. Ask the seller for a refreshed quote.", "expired");
  }
  if (event === "expire" && !(validUntil && new Date(now) > new Date(validUntil))) {
    throw new TransitionRejected("A quote version expires only after its validity date has passed.", "not-yet-expired");
  }
  const effects = [...rule.effects];
  if (event === "accept" && phase >= 2) effects.push("create_order_request");
  return { from: state, to: rule.to, event, actor, effects };
}

/** What a customer link shows for a quote version. An outdated offer is never presented as current. */
export function evaluateQuoteLink({ linkRevoked = false, linkExpired = false, state, validUntil = null, isLatest = true, now = new Date() }) {
  if (linkRevoked || linkExpired) return { visible: false, reason: "link-unavailable" };
  if (state === "withdrawn") return { visible: true, mode: "withdrawn", canAnswer: false, banner: "The seller has withdrawn this quote." };
  if (state === "superseded" || !isLatest) {
    return { visible: true, mode: "outdated", canAnswer: false, banner: "A newer version of this quote is available.", showLatestButton: true };
  }
  const expired = state === "expired" || (validUntil && new Date(now) > new Date(validUntil) && state === "sent");
  if (expired) return { visible: true, mode: "expired", canAnswer: false, banner: "This quote has expired. Ask the seller for a refreshed quote." };
  if (state === "accepted") return { visible: true, mode: "accepted", canAnswer: false, banner: "You told the seller you would like to go ahead. They will confirm availability and terms with you." };
  if (state === "declined") return { visible: true, mode: "declined", canAnswer: false, banner: "You declined this quote." };
  if (state === "changes_requested") return { visible: true, mode: "changes_requested", canAnswer: false, banner: "You asked for changes. The seller will send a revised quote." };
  if (state === "sent") return { visible: true, mode: "current", canAnswer: true, banner: null };
  return { visible: false, reason: "not-sent" };
}

/** A change to the room or product after sending creates a new plan version and marks the quote outdated. */
export function markOutdatedOnPlanChange(sentPlanHash, currentPlanHash) {
  return sentPlanHash !== currentPlanHash;
}
