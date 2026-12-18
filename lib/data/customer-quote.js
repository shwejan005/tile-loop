import "server-only";

import { createClient } from "../supabase/server.js";
import { hashLinkToken, isPlausibleToken } from "../business/tokens.js";

/** The customer's view of a quote, by link token. Returns null for anything that is not a usable link. */
export async function getCustomerQuote(token, mode = "exact") {
  if (!isPlausibleToken(token)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_customer_quote", { p_token_hash: hashLinkToken(token), p_mode: mode === "latest" ? "latest" : "exact" });
  if (error || data?.status !== "ok") return null;
  return data;
}
