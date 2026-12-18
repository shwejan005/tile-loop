import { connection } from "next/server";
import { getCustomerQuote } from "../../../../lib/data/customer-quote.js";
import CustomerQuote, { UnavailableQuote, customerQuoteMetadata } from "../../../../components/business/CustomerQuote.jsx";

export async function generateMetadata({ params }) {
  const { token } = await params;
  return customerQuoteMetadata(await getCustomerQuote(token, "latest"));
}

export default async function QuotePage({ params }) {
  await connection();
  const { token } = await params;
  const quote = await getCustomerQuote(token, "latest");
  if (!quote) return <UnavailableQuote />;
  return <CustomerQuote quote={quote} token={token} latestMode={true} />;
}
