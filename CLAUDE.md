@AGENTS.md

## TileLoop project context

TileLoop is an early-stage, browser-based tile installation planning and visualization prototype. It is being evaluated for practical usefulness; it is not a finished commercial product.

- **Implemented:** irregular room geometry; obstacles and openings (pillars, doorways, other cut-outs); tile sizes and installation patterns (straight-lay and others); numbered tile pieces; 2D and 3D layout views; material estimation and cut planning; identifying offcuts that *may* be reusable.
- **Demo:** https://tileloop.vercel.app/demo (no login, sample data, nothing is saved).
- **Funding:** selected for the AGSI Youth Microgrant for Circularity (associated with Sustain Labs Paris): an AED 500 microgrant paid after the initial stage, a two-month mentorship period with three clinics, and evidence-based reporting (photos, videos).
- **Pilot (planned, not completed):** compare TileLoop's layouts and material estimates against a real installer's own estimates for five anonymized rooms in the UAE (Ras Al Khaimah area), then record differences, limitations and installer feedback. Criteria: material estimation, layout accuracy, cutting requirements, offcut opportunities, usability, practical fit. Differences from the installer are to be investigated, not assumed to be improvements.
- **Circularity angle:** waste prevention through better planning (planning → informed cutting → better material use → potential offcut reuse). The environmental benefits are hypotheses to validate.
- **Future ideas, not built:** installer adoption, distributor integration, inventory planning, cross-job offcut matching, industry partnerships, a rigorous sustainability-measurement method.
- **Team:** developed remotely from Hyderabad, India by a CS undergraduate; a local contact in Ras Al Khaimah helps coordinate the pilot.

### Accuracy rules for anything written about TileLoop

- Never exaggerate the current implementation. Keep implemented features, future plans, pilot objectives and verified results clearly separate.
- Call the five-room UAE comparison a pilot validation plan until it is actually completed with results.
- Do not invent waste-reduction, cost-saving or environmental-impact percentages. Do not claim zero waste or guaranteed waste elimination. Not every offcut can be reused.
- TileLoop is planning software, not a physical recycling solution.
- No claims of customers, commercial adoption, or partnerships, sponsorship or endorsement by RAK Ceramics or any other organization unless confirmed.
- The AED 500 is a microgrant, not an investment. Do not invent a budget breakdown or say money was spent on something without confirmation.
- Prefer realistic, evidence-based wording over startup hype.

## Design skills in this repo

`.claude/settings.json` registers plugin marketplaces and enables these plugins for this project. Claude Code asks each person to trust and install them the first time they open the repo.

- UI and design: Hallmark (`/hallmark`), Impeccable (`/impeccable`), unslop (`/unslop`), Astryx (`astryx`), 21st.dev (`21st` skills plus the 21st MCP server, OAuth sign-in on first use), Diagram Design (`diagram-design`).
- Writing and research: Humanizer (`humanizer`), last30days (`/last30days`).
- Coding style: Ponytail, which is on in every session through its hooks and pushes toward writing less new code.

Vendored skills in `.claude/skills/`: Hairline (`/hairline-create`, `/hairline-adopt`, from lucasmarkes/hairline, MIT) and taste (`/taste <url>`, from senlindesign/taste-skill, MIT per its README). `/taste` uses the Playwright MCP server declared in `.mcp.json`.

Use these for UI work, but keep TileLoop's current UI stack: do not add Astryx or other UI libraries unless asked. When writing about TileLoop with Humanizer or any other skill, the accuracy rules above still apply.
