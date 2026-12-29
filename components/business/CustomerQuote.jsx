import Link from "next/link";
import BrandGlyph from "../BrandGlyph.jsx";
import QuoteResponse from "./QuoteResponse.jsx";
import LayoutPreview from "./LayoutPreview.jsx";
import { evaluateQuoteLink } from "../../lib/business/quote-state.js";
import { formatMoney } from "../../lib/business/money.js";
import { whatsappLink } from "../../lib/business/phone.js";

const when = (value) => new Date(value).toLocaleDateString("en-AE", { timeZone: "Asia/Dubai", dateStyle: "long" });
const UNIT = { tile: "per tile", carton: "per carton", m2: "per m²" };

export function customerQuoteMetadata(quote, fallback = "Quote") {
  if (!quote) return { title: fallback, robots: { index: false, follow: false }, referrer: "no-referrer" };
  const total = formatMoney(quote.pricing.totalMinor, quote.currency);
  return {
    title: `Quote ${quote.quoteNumber} from ${quote.sellerName}`,
    description: `${total}, valid until ${when(quote.validUntil)}.`,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    openGraph: { title: `Quote ${quote.quoteNumber} from ${quote.sellerName}`, description: `${total}, valid until ${when(quote.validUntil)}.`, type: "website" },
  };
}

export function UnavailableQuote() {
  return (
    <main className="cq-page"><div className="cq-card cq-unavailable">
      <h1>This quote link is not available.</h1>
      <p>It may have been mistyped, closed or replaced. Please ask the seller to send you a new link.</p>
    </div></main>
  );
}

export default function CustomerQuote({ quote, token, latestMode = false }) {
  const status = evaluateQuoteLink({ state: quote.state, validUntil: quote.validUntil, isLatest: quote.isLatest });
  const money = (minor) => formatMoney(minor, quote.currency);
  const p = quote.pricing;
  const digits = String(quote.sellerWhatsapp || "").replace(/\D/g, "");
  const whatsappHref = digits ? whatsappLink(digits, `Hello, about quote ${quote.quoteNumber}`) : null;
  const discounts = p.lineDiscountsMinor + p.quoteDiscountMinor;

  return (
    <main className="cq-page">
      <header className="cq-head"><BrandGlyph /><span>{quote.sellerName}</span></header>
      <div className="cq-card">
        <p className="cq-kicker">Quote {quote.quoteNumber} · version {quote.versionNumber}</p>
        <h1>{quote.customerName ? `Hello ${quote.customerName.split(" ")[0]}, here is your quote.` : "Here is your quote."}</h1>
        {status.banner && (
          <p className={`cq-banner cq-banner-${status.mode}`} role="status">
            {status.banner} {status.showLatestButton && !latestMode && <Link href={`/q/${token}/latest`}>See the latest version</Link>}
          </p>
        )}
        <p className="cq-total"><span>Total</span><strong>{money(p.totalMinor)}</strong></p>
        <p className="cq-valid">Valid until {when(quote.validUntil)}</p>

        <ul className="cq-lines">
          {p.lines.map((line) => (
            <li key={line.productId}>
              <div><strong>{line.name}</strong><small>{line.code} · {line.rooms.join(", ")}</small></div>
              <div className="cq-qty">{line.basis.unit === "carton" ? `${line.basis.cartons} cartons` : `${line.basis.tiles} tiles`}<small>{line.unitPrice} {UNIT[line.priceUnit]}</small></div>
              <div className="cq-amt">{money(line.totalMinor)}</div>
            </li>
          ))}
        </ul>
        <details className="cq-terms" open>
          <summary>How the quantities were worked out</summary>
          <ul className="cq-lines">
            {p.lines.map((line) => (
              <li key={`why-${line.productId}`}>
                <div><strong>{line.name}</strong>
                  <small>{line.quantity.stockTiles} tiles for the layout after cutting{line.quantity.breakageTiles != null ? `, + ${line.quantity.breakageTiles} for breakage while laying, + ${line.quantity.spareTiles} kept as repair spares` : `, + ${line.quantity.reserveTiles} reserve`} = {line.quantity.tilesAfterReserve} tiles{line.quantity.cartons ? `. Sold in whole cartons of ${line.quantity.tilesPerCarton}, so ${line.quantity.cartonRoundingTiles} more come with the last carton` : ""}.</small></div>
              </li>
            ))}
          </ul>
          <p className="cq-note">Repair spares are tiles you keep for future repairs, ideally from the same batch. They are not needed to finish the job.</p>
        </details>
        {p.job && (
          <details className="cq-terms" open>
            <summary>Your layout{p.job.strategy === "minimum" ? " (fewest tiles)" : " (balanced border cuts)"}</summary>
            {p.job.comparison?.balanced && p.job.comparison?.minimum && (
              <p className="cq-note">Two layouts were compared for this job: balanced border cuts need {p.job.comparison.balanced.requiredTiles} tiles for the layout; fewest-tiles needs {p.job.comparison.minimum.requiredTiles}. This quote uses the {p.job.strategy === "minimum" ? "fewest-tiles" : "balanced"} layout.</p>
            )}
            {p.job.rooms.map((room) => (
              <figure key={room.id} className="cq-layout">
                <LayoutPreview room={room} />
                <figcaption>{room.name}: {(room.widthMm / 1000).toFixed(2)} × {(room.lengthMm / 1000).toFixed(2)} m, {room.fullTiles} full tiles and {room.cutPieces} cut pieces. Tinted pieces are cut; amber pieces are narrower than 50 mm and may break when cut.</figcaption>
              </figure>
            ))}
          </details>
        )}
        <dl className="cq-sum">
          <div><dt>Subtotal</dt><dd>{money(p.subtotalMinor)}</dd></div>
          {discounts > 0 && <div><dt>Discounts</dt><dd>−{money(discounts)}</dd></div>}
          {p.deliveryMinor > 0 && <div><dt>Delivery</dt><dd>{money(p.deliveryMinor)}</dd></div>}
          {p.taxMinor > 0 && <div><dt>Tax{p.pricesIncludeTax ? " (included)" : ""}</dt><dd>{money(p.taxMinor)}</dd></div>}
        </dl>

        <p className="cq-note">This is a quote, not a tax invoice. Quantities are a planning estimate from the layout. {quote.sellerName} confirms stock, the final price and delivery with you before anything is ordered.</p>
        {quote.deliveryArea && <p className="cq-note">Delivery area: {quote.deliveryArea}</p>}
        <p className="cq-note">Questions: {quote.supportContact || quote.sellerWhatsapp}</p>
        {quote.termsText && <details className="cq-terms"><summary>Terms</summary><p>{quote.termsText}</p></details>}
        <p className="cq-note"><a href={`/q/${token}/pdf`}>Download as PDF</a></p>
      </div>
      <QuoteResponse token={token} mode={status.mode} whatsappHref={whatsappHref} />
    </main>
  );
}
