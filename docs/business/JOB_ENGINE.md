# Whole-job engine (algorithm `tileloop-job-1`)

Code: `lib/job/` (room layouts, cross-room pool, job plan, snapshot, installation report). Quotes call it through `prepareQuote` in `lib/business/quote-input.js`, in the browser (a worker) for the preview and again on the server before anything is saved.

## What one quote calculates
1. Each rectangular room is laid out twice with the existing planner (`lib/planner.js`): **balanced** (centred) and **minimum tiles** (the installer planner's origin search, `lib/optimizer/layout-search.js`). The search was reused unchanged.
2. Rooms are grouped by tile product and stock-tile frame. Only rooms in a group share offcuts. A different SKU is a different group.
3. Within a group every cut piece from every room goes into one pool and is packed onto stock tiles (`lib/job/pool.js`, built on `lib/cutting/nesting.js`). A tile opened for one room can supply a cut in another. If pooling would not use fewer tiles than planning rooms alone, each room keeps its own result.
4. The whole job is priced for each strategy, so the two options compare like with like. The chosen option becomes the quote; both options' headline numbers are saved with it.

## Objective hierarchy (lexicographic, never one blended score)
1. A cut narrower than 100 mm is a hard-rule violation: fewer violations always wins.
2. Fewest stock tiles. 3. Fewer cuts. 4. Larger smallest cut.
Balanced skips the search and is the centred layout. Minimum is never worse than balanced on this ordering, but its border pieces need not match on opposite walls.

## Four different numbers
- Area-only lower bound: a floor from room area, not installable.
- Layout requirement (`requiredTiles`): full tiles plus tiles opened for cuts, after offcut reuse.
- Breakage allowance: a percentage of the layout requirement, added afterwards, never inside the optimisation.
- Repair spares: a separate number the seller sets (placeholder suggestion). Then whole cartons; the extra tiles from rounding are shown.

## Checks built in
- `validateLayout`: overlap, area outside the room, uncovered area (not measured for diagonal patterns). A layout that fails is rejected.
- `auditPool`: every cut placed once, inside its tile, no overlapping placements, saw allowance present, room totals add up to the group total. A failing audit aborts the calculation.

## Known limits
- Rooms may be any outline the planner accepts (L-shapes, openings, obstacles, several zones). Quote area is the installable floor, not the bounding box.
- Cuts are packed as bounding boxes in the tile frame, without rotation. Factory-edge or rectified-edge needs and directional glaze are not modelled.
- Herringbone is planned room by room (no pooling, no minimum-tile search).
- Each room's start position is chosen for that room, then rooms are pooled. Choosing starts jointly across rooms could save more and is not done.
- Layout search takes roughly 0.2 to 0.4 s per room on a development machine; the preview runs in a worker and is cancelled when inputs change.
- No pilot or installer comparison has been run. Savings figures here are calculated from the planner, not measured on a site.

## Saved projects
`business_projects` and `project_rooms` (migration `20261210…`) hold a project, its rooms, outlines and planning settings. `save_project` replaces the room list in one transaction; `send_project_quote` sends a quote and attaches it to the project in one transaction. Quote versions stay immutable snapshots.

## How this is tested
`node --test` (engine, quotes), `supabase/tests/business/run.sh` (SQL, plain PostgreSQL), `scripts/business-integration.sh` (whole flow through PostgREST on a disposable database; also run in CI). Not covered: the Next.js server actions and sign-in with a real Supabase stack, and the four Playwright tests that need one.

## Performance (measured 2026-12-29, one cloud container core, Node, both strategies planned)
Synthetic jobs of mixed room sizes, 60x120 tile, ~20% of rooms on a second product:
4 rooms 0.9 s, 10 rooms 1.6 s, 20 rooms 2.8 s, 40 rooms 5.3 s. Roughly linear. The builder runs this in a Web Worker with progress and cancels it when inputs change, so the page stays responsive; the app accepts at most 30 rooms per quote or project, which is inside the measured range (about 4 s for both options at 30 rooms by interpolation between the 20 and 40 room runs). Results are cached per room input, so editing one room re-plans only that room. Phone-class devices are slower; not measured.

## Not built, with reasons
- **Tile batch / shade fields on the catalogue**: needs a catalogue migration and UI on the live database. Not done in this PR so the release stays at two migrations. Until then, quote text must not claim batch matching.
- **Rate limiting**: the customer link RPC (`get_customer_quote`) and the accept/decline calls are public. Link tokens are long random values stored hashed, so guessing is impractical, but there is no request throttling in the app. Put Vercel Firewall rate limiting (or Supabase API limits) on `/q/*` and the quote action routes before wide use. Configuration of the live project was not changed.
- **Joint start positions across rooms**: each room picks its own start; pooling happens after.
