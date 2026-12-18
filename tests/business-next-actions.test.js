import test from "node:test";
import assert from "node:assert/strict";
import { nextActions } from "../lib/business/next-actions.js";

const now = new Date("2026-12-18T08:00:00Z");
const quote = (id, state, validDays, name = "Aisha") => ({ id, quote_number: `Q-${id}`, customer: { name }, latest: { state, valid_until: new Date(now.getTime() + validDays * 86_400_000).toISOString() } });

test("derives actions for quotes, orders and stock", () => {
  const items = nextActions({
    now, canSell: true, canManageStock: true,
    quotes: [quote("1", "changes_requested", 5), quote("2", "accepted", 5), quote("3", "accepted", 5), quote("4", "sent", 2), quote("5", "sent", -1), quote("6", "sent", 20), quote("7", "declined", 5)],
    orders: [{ id: "o1", order_number: "O-1", status: "requested", quote: { id: "3" } }, { id: "o2", order_number: "O-2", status: "ready", quote: { id: "9" } }],
    stock: [{ quantity: "2", low_stock_threshold: "5", as_of: now.toISOString() }, { quantity: "50", low_stock_threshold: null, as_of: "2026-12-01T00:00:00Z" }],
  });
  const keys = items.map((item) => item.key);
  assert.deepEqual(keys.filter((key) => !key.startsWith("stock")).sort(), ["accepted-2", "changes-1", "expiring-4", "lapsed-5", "order-o1"]);
  assert.ok(keys.includes("stock-low") && keys.includes("stock-stale"));
  assert.equal(items.at(-1).level, "watch", "urgent items sort first");
});

test("warehouse sees only stock items; an accepted quote with an order is not flagged", () => {
  const stock = [{ quantity: "0", low_stock_threshold: "1", as_of: now.toISOString() }];
  const wh = nextActions({ now, canSell: false, canManageStock: true, quotes: [quote("1", "accepted", 5)], orders: [], stock });
  assert.deepEqual(wh.map((item) => item.key), ["stock-low"]);
  const sales = nextActions({ now, canSell: true, canManageStock: false, quotes: [quote("1", "accepted", 5)], orders: [{ id: "o", order_number: "O-1", status: "confirmed", quote: { id: "1" } }], stock: [] });
  assert.deepEqual(sales, []);
});
