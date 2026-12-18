import { QUOTE_EXPIRING_SOON_DAYS } from "./defaults.js";
import { stockStatus } from "./stock.js";

const DAY = 86_400_000;

/**
 * What needs attention today, derived from quotes, orders and stock. Nothing is stored: the list is rebuilt from current
 * records each time, so it cannot drift from them.
 * quotes: [{ id, quote_number, customer: { name }, latest: { state, valid_until } }]
 * orders: [{ id, order_number, status, quote: { id } }]   stock: stock rows   role flags: { canSell, canManageStock }
 */
export function nextActions({ quotes = [], orders = [], stock = [], canSell, canManageStock, now = new Date() }) {
  const items = [];
  if (canSell) {
    const ordered = new Set(orders.map((order) => order.quote?.id));
    for (const quote of quotes) {
      const latest = quote.latest;
      if (!latest) continue;
      const who = quote.customer?.name ? ` (${quote.customer.name})` : "";
      const href = `/business/quotes/${quote.id}`;
      if (latest.state === "changes_requested") items.push({ key: `changes-${quote.id}`, level: "act", label: `${quote.quote_number}${who}: the customer asked for changes.`, href });
      else if (latest.state === "accepted" && !ordered.has(quote.id)) items.push({ key: `accepted-${quote.id}`, level: "act", label: `${quote.quote_number}${who}: accepted, no order request yet.`, href });
      else if (latest.state === "sent") {
        const left = (new Date(latest.valid_until) - now) / DAY;
        if (left < 0) items.push({ key: `lapsed-${quote.id}`, level: "act", label: `${quote.quote_number}${who}: passed its valid-until date.`, href });
        else if (left <= QUOTE_EXPIRING_SOON_DAYS) items.push({ key: `expiring-${quote.id}`, level: "watch", label: `${quote.quote_number}${who}: expires in ${Math.max(1, Math.ceil(left))} day${Math.ceil(left) > 1 ? "s" : ""}.`, href });
      }
    }
    for (const order of orders) {
      if (order.status === "requested") items.push({ key: `order-${order.id}`, level: "act", label: `${order.order_number}: waiting for you to confirm quantities.`, href: `/business/orders/${order.id}` });
    }
  }
  const flagged = stock.map((entry) => stockStatus(entry, now));
  const low = flagged.filter((status) => status.low).length;
  const stale = flagged.filter((status) => status.stale).length;
  if (low) items.push({ key: "stock-low", level: canManageStock ? "act" : "watch", label: `${low} stock row${low > 1 ? "s are" : " is"} at or under the low-stock level.`, href: "/business/stock" });
  if (stale) items.push({ key: "stock-stale", level: "watch", label: `${stale} stock row${stale > 1 ? "s have" : " has"} not been confirmed in over a week.`, href: "/business/stock" });
  return items.sort((a, b) => (a.level === b.level ? 0 : a.level === "act" ? -1 : 1));
}
