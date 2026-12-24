import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import AppHeader from "../components/AppHeader.jsx";
import BrandGlyph from "../components/BrandGlyph.jsx";
import HeroPlan, { getSamplePlan } from "../components/HeroPlan.jsx";
import HeroParallax from "../components/HeroParallax.jsx";
import Reveal from "../components/Reveal.jsx";
import StepFigure from "../components/StepFigure.jsx";
import { getAuthContext } from "../lib/supabase/server.js";
import { isSupabaseConfigured } from "../lib/supabase/config.js";
import { formatNumber } from "../lib/planner.js";

const STEPS = [
  { figure: "room", title: "Measure the room", body: "Width and length, or a full outline with columns, floor openings and doorways. Trace it over a photo, enter laser readings wall by wall, or import a DXF." },
  { figure: "tile", title: "Choose the tile", body: "Tile size, grout joint and the saw’s kerf, typed in or picked from a supplier format. Millimetres, centimetres, metres, feet or inches." },
  { figure: "layout", title: "Set the layout", body: "Straight lay, offsets, diagonal or herringbone. Centre the pattern, start from a corner, or search for the start that needs the fewest tiles." },
  { figure: "order", title: "Finish the order", body: "Add a buffer for breakage, round to cartons, then export the cut list, a PDF installation plan or a dealer order sheet." },
];

const Arrow = () => <svg className="btn-arrow" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 7h11M8 3l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;

export default async function HomePage() {
  await connection();
  if (isSupabaseConfigured()) {
    const auth = await getAuthContext();
    if (auth.status === "authenticated") redirect("/dashboard");
  }
  const startHref = isSupabaseConfigured() ? "/signup" : "/setup";
  const plan = getSamplePlan();
  const orderQuantity = plan ? (plan.cartonsToOrder || plan.orderQuantity) : null;
  const orderUnit = plan?.cartonsToOrder ? "cartons" : "tiles";

  return (
    <div className="landing">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <div className="landing-header-wrap"><AppHeader tone="dark" /></div>
      <main id="main-content">
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-hero-light" aria-hidden="true" />
          <div className="lp-hero-inner">
            <div className="lp-hero-copy">
              <p className="lp-overline">Tile planning software for installers</p>
              <h1 id="lp-hero-title" className="lp-hero-title">
                <span className="lp-line"><span>Plan every cut</span></span>
                <span className="lp-line"><span>before the mortar</span></span>
                <span className="lp-line"><span>is mixed.</span></span>
              </h1>
              <p className="lp-hero-lede">TileLoop is an early-stage planner for tile installers and contractors. Draw the room, choose the tile and pattern, and see every numbered piece, cut and possible offcut before work starts.</p>
              <div className="lp-actions">
                <Link className="primary-action lp-cta" href="/demo">Try the interactive demo <Arrow /></Link>
                <Link className="lp-ghost" href={startHref}>Create installer workspace</Link>
              </div>
            </div>

            <HeroParallax className="lp-stage">
              <div className="lp-floor"><HeroPlan plan={plan} /></div>
            </HeroParallax>
          </div>

          {plan && <dl className="lp-hero-facts" aria-label="Sample room, calculated live">
            <div className="lp-fact-caption"><dt>Sample room</dt><dd>L-shaped, one column, one floor opening, half-offset pattern. Calculated live by the same engine as the demo.</dd></div>
            <div><dt>Suggested order</dt><dd><strong>{orderQuantity}</strong> {orderUnit}</dd></div>
            <div><dt>Stock tiles</dt><dd><strong>{plan.stockTiles}</strong> tiles</dd></div>
            <div><dt>Cut pieces</dt><dd><strong>{plan.cutPieces.length}</strong> numbered</dd></div>
          </dl>}
        </section>

        <section className="lp-steps" aria-labelledby="lp-steps-title">
          <div className="lp-steps-intro">
            <h2 id="lp-steps-title" className="lp-section-title">From tape measure to order sheet.</h2>
            <div>
              <p>The planner follows the order an installer already works in. Four steps, with the plan and the estimate redrawing as you type.</p>
              <Link className="text-link" href="/demo">Open the four steps in the demo</Link>
            </div>
          </div>
          <ol className="lp-step-list">
            {STEPS.map((step, index) => (
              <Reveal as="li" key={step.title} className="lp-step" delay={index * 90}>
                <span className="lp-step-number" aria-hidden="true">{index + 1}</span>
                <StepFigure name={step.figure} />
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </Reveal>
            ))}
          </ol>
        </section>

        <section className="lp-outputs" aria-labelledby="lp-outputs-title">
          <div className="lp-outputs-head">
            <h2 id="lp-outputs-title" className="lp-section-title">What you take to site.</h2>
            <p>One plan, read three ways. Each output comes from the same calculation, so the numbers on the drawing, the cut list and the order agree.</p>
          </div>
          <div className="lp-output-grid">
            <article className="lp-output lp-output-wide">
              <div className="lp-output-art lp-art-pieces" aria-hidden="true">
                {Array.from({ length: 36 }, (_, index) => <span key={index} className={index % 6 === 5 || index >= 30 || index === 14 ? "is-cut" : ""}>{index + 1}</span>)}
              </div>
              <div className="lp-output-text"><h3>Numbered pieces</h3><p>Every full tile and cut gets an ID you can find in the 2D plan, the 3D view and the printed plan. Select a piece to see its size.</p></div>
            </article>
            <article className="lp-output">
              <div className="lp-output-art lp-art-list" aria-hidden="true">
                {plan?.schedule.slice(0, 4).map((row, index) => <span key={index}><i className={row.full ? "" : "is-cut"} /> {formatNumber(row.w)} × {formatNumber(row.h)}<b>× {row.qty}</b></span>)}
              </div>
              <div className="lp-output-text"><h3>A cut list</h3><p>Pieces grouped by size with their locations. Download it as CSV, print a plan page, or save a PDF.</p></div>
            </article>
            <article className="lp-output">
              <div className="lp-output-art lp-art-offcut" aria-hidden="true"><span className="lp-offcut-stock" /><span className="lp-offcut-used" /></div>
              <div className="lp-output-text"><h3>Offcuts that may be reusable</h3><p>Leftovers big enough to keep are listed, and some cuts are planned from other cuts’ offcuts. Not every offcut can be used; the installer decides on site.</p></div>
            </article>
          </div>
        </section>

        <section className="lp-honest" aria-labelledby="lp-honest-title">
          <div className="lp-honest-inner">
            <h2 id="lp-honest-title" className="lp-honest-title">An estimate is a starting point, not a promise.</h2>
            <div className="lp-honest-body">
              <p>Cut nesting is heuristic. Kerf is reserved on every cut, but breakage and the order of cutting on site can change what actually gets reused. Check carton counts against the packaging.</p>
              <p>The idea behind TileLoop is that planning cuts before buying may reduce over-ordering and make offcut reuse easier to see. That is a hypothesis. No waste or cost saving has been measured yet, and a plan can come out higher than a quick area estimate because cuts and kerf use stock.</p>
              <div className="lp-pilot">
                <h3>Planned next: a pilot comparison</h3>
                <p>We plan to compare TileLoop’s layouts and material estimates with a working installer’s own estimates for five anonymised rooms in the Ras Al Khaimah area, and to record the differences, limitations and installer feedback, whichever way they fall.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-audience" aria-label="Who TileLoop is for">
          <article>
            <h2>Tile installers and contractors</h2>
            <p>The people who plan the room, order the material and make the cuts. Save versioned plans per project, compare them with your own estimate, and record what the job actually used.</p>
          </article>
          <article>
            <h2>Homeowners and project clients</h2>
            <p>They open a read-only plan their installer shares by link. They don’t need an account and can’t change the plan.</p>
          </article>
          <p className="lp-model-note">TileLoop is trade software in early evaluation. Pricing and packaging are not validated yet; today each workspace belongs to one person, with no billing or team seats.</p>
        </section>

        <section className="lp-final" aria-labelledby="lp-final-title">
          <h2 id="lp-final-title" className="lp-final-title">Try it on a sample room.</h2>
          <p>No sign-in. Nothing you change in the demo is saved.</p>
          <div className="lp-actions lp-actions-center">
            <Link className="primary-action lp-cta" href="/demo">Open the demo <Arrow /></Link>
            <a className="lp-ghost is-light" href="/field">Use the offline field planner</a>
          </div>
        </section>
      </main>
      <footer className="footer lp-footer">
        <span className="footer-brand"><BrandGlyph />TileLoop</span>
        <p>Estimates, not a substitute for on-site professional judgment.</p>
        <nav aria-label="Footer"><Link href="/demo">Demo</Link><a href="/field">Field planner</a><Link href="/privacy">Privacy</Link><Link href="/login">Sign in</Link><Link href={startHref}>Get started</Link></nav>
      </footer>
    </div>
  );
}
