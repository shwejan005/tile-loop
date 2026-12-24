# How TileLoop compares, and what is not known yet

TileLoop is an early-stage prototype. Nothing below is a measured result. Competitor rows are vendor claims from public pages, not hands-on tests (see [COMPETITOR_MONITORING.md](../COMPETITOR_MONITORING.md) for sources and dates).

| Way to get a tile order | What it does | Evidence status |
|---|---|---|
| Installer's own method (often floor area plus a buffer) | Fast, familiar; ignores cut layout and kerf | Not yet recorded. The planned five-room UAE pilot would capture the installer's own number |
| Supplier or manufacturer room calculators and visualizers | One example read on 24 December 2026: the RAK Ceramics UAE online shop shows a "Surface Calculator" on a tile page ([example page](https://onlineshop.rakceramics.com/ae_en/akoya-white-arb14akoywhezmsnlr.html)). The buyer enters rectangular section widths and heights in metres and a waste percentage; it shows area, waste, total area and boxes required, and the page suggests ordering at least 10% extra for cuts. It has no layout, cut or offcut view. Other suppliers have not been reviewed | Read from the public page, not tested hands-on; the page was read from a stored copy, so re-check before quoting. Not a partnership or endorsement |
| MeasureSquare, Layometry, TilePlan Pro | Layout, cut lists and estimates; some claim offcut reuse, plan import or more patterns than TileLoop | Vendor claims, not tested hands-on |
| TileLoop | Numbered pieces, kerf-aware cut nesting, offcut candidates, quick area estimate shown beside the plan's order | Prototype; heuristic nesting; not validated against real jobs |

## What TileLoop shows today
For one room, the planner shows a quick estimate (area plus buffer) next to its own suggested order. The plan's order can be higher than the quick estimate, because cuts and kerf use whole stock tiles. A lower order than the quick estimate would be a hypothesis to test, not a result.

## Not available yet
- Emissions per tile: needs a verified supplier source. None is included, and no figure is estimated.
- Any waste, cost or emissions saving: not measured.
- A typical order against a TileLoop order across real rooms: depends on the pilot.

## Template for the pilot comparison (no numbers yet)
For each of the five rooms, record side by side: the installer's own tile count, TileLoop's quick estimate (area + buffer), TileLoop's suggested order, and what the job actually used. Differences are to be investigated, not assumed to be improvements.
