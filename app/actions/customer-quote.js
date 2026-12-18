"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "../../lib/supabase/server.js";
import { hashLinkToken, isPlausibleToken } from "../../lib/business/tokens.js";

const KINDS = ["accept", "decline", "request_changes", "request_refresh"];
const ERRORS = {
  outdated: "A newer version of this quote is available. Open the latest version to answer it.",
  expired: "This quote has expired. Ask for a refreshed quote.",
  withdrawn: "The seller has withdrawn this quote.",
  unavailable: "This link is no longer available.",
  "message-too-long": "Please keep your message under 1,000 characters.",
  "not-answerable": "This quote can no longer be answered.",
  "not-expired": "This quote has not expired.",
};

/** A customer answer. Acceptance records that the customer would like to go ahead; it creates no order. */
export async function respondToQuoteAction(token, kind, message) {
  if (!isPlausibleToken(token) || !KINDS.includes(kind)) return { ok: false, error: ERRORS.unavailable };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("respond_to_quote", { p_token_hash: hashLinkToken(token), p_kind: kind, p_message: typeof message === "string" ? message.slice(0, 1100) : null });
  if (error || !data) return { ok: false, error: "Something went wrong. Please try again." };
  if (!data.ok) return { ok: false, error: ERRORS[data.error] || ERRORS.unavailable };
  revalidatePath(`/q/${token}`);
  return { ok: true, state: data.state, already: Boolean(data.already) };
}
