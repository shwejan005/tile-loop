# lib/business

Pure, database-free logic for TileLoop Business (Phase 1). Everything here is deterministic and unit-tested; nothing imports Next.js or Supabase.

| Module | Responsibility |
| --- | --- |
| `decimal.js` | Exact decimal fractions (BigInt). No floating point for prices or carton counts. |
| `money.js` | Minor-unit money, half-up rounding, AED formatting. |
| `pricing.js` | Quantity basis (purchased cartons, never floor area), line subtotals per tile/carton/m², discounts, delivery, tax, floor-price warning, customer-safe copy. |
| `quantities.js` | Project-level reserve and carton rounding (once), the surplus accounting identity, incomplete-data rules. |
| `csv.js`, `catalog-import.js` | CSV reader and the Phase 1 import validation (passed / warning / blocked per row). |
| `quote-state.js` | Quote version transitions and what a customer link shows. |
| `tokens.js`, `phone.js` | Link tokens (hash only is stored) and UAE-first WhatsApp numbers. |
| `defaults.js` | UAE region configuration and seller-setting defaults. Anything the audit leaves to the first seller is `null` or a labelled placeholder. |

`tests/business/reference-cases.js` holds the reference cases. Their expected values are **provisional**: hand-derived by the implementer, not yet independently verified as the audit requires.
