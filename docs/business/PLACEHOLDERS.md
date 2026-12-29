# Placeholders and open decisions

TileLoop Business is an early-stage prototype. This page lists every value that stands in for a real decision, and every
decision that is not made. Nothing here is a measured or agreed figure. When a value is replaced, update this page.

## Values in the code that are placeholders

| Value | Where | Current value | Who decides |
| --- | --- | --- | --- |
| Catalog coverage tolerance | `lib/business/defaults.js` | 2 % | The first seller, after seeing real price lists |
| Catalog price outlier ratio | `lib/business/defaults.js` | 3 | The first seller |
| Customer link grace after a quote expires | `organization_settings.quote_link_grace_days` | 90 days | The first seller |
| Quick-plan grout and saw cut | `lib/business/defaults.js` | 3 mm and 3 mm | The first seller or installer |
| Quick-plan reserve | planner default | 10 % | The seller (editable per organisation and per quote) |
| Reference-case expected values | `tests/business/reference-cases.js` | Hand-derived by the build, `verifiedBy: null` | An independent calculation by a person |

## Values that start empty on purpose

Quote validity, tax rate, whether prices include tax, WhatsApp number, delivery area, support contact and terms text are
set by each seller. The quote builder refuses to send until validity and a WhatsApp number exist. TileLoop does not
suggest a tax rate or terms.

## Decisions not yet made (non-code gates)

- Named first seller and the real catalog and prices for their tenant.
- Legal view on what a customer's "I would like to go ahead" means. The product wording says it records intent only and
  creates no order, reservation or payment.
- Independently calculated reference cases for the quantity rules (see above).
- Data retention period for quotes, customers and the activity log. Nothing is deleted automatically; owners can export
  data and remove a customer's name and number.
- Backup, restore and recovery targets for the production database.
- Privacy notice and consent wording for customers who receive quotes on WhatsApp.

## Known limits

- Customer link requests are not rate limited in the application; unknown-token attempts are written to the activity log
  and could be flooded by a scripted caller. Rate limiting belongs at the edge.
- The SQL tests run on plain PostgreSQL with a stand-in for Supabase's auth schema. They have not been run with
  `supabase test db` or `supabase db lint`.
- The existing installer planner rounds reserve tiles with floating point and can order one tile too many in a small
  share of tile and reserve combinations. The Business quote path uses exact decimal arithmetic instead.
- Phase 1 has no orders, reservations, payments, stock holds or delivery tracking.
- Environmental or cost benefits are not claimed anywhere in the product.

## Repair-spare suggestion (added with the whole-job engine)

`SPARE_RECOMMENDATION_PLACEHOLDER` in `lib/business/defaults.js`: suggest 2% of the tiles the layout needs, never fewer than 2. A starting point only, not an industry figure and not measured from any job. The seller edits the number per tile on every quote; the quote shows it apart from the layout requirement and the breakage allowance. Replace it with the first seller's own policy.
