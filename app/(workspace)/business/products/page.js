import { getBusinessContext } from "../../../../lib/business/context.js";
import { getProducts } from "../../../../lib/data/business.js";
import { formatMoney, toMinor } from "../../../../lib/business/money.js";
import AddProductForm from "../../../../components/business/AddProductForm.jsx";

export const metadata = { title: "Products" };

const VERIFICATION = { "manufacturer-confirmed": "Manufacturer-confirmed", "seller-entered": "Seller-entered", unverified: "Unverified" };
const PRICE_UNIT = { tile: "per tile", carton: "per carton", m2: "per m²" };

function price(listing) {
  if (!listing || listing.price == null) return "No price";
  try { return `${formatMoney(toMinor(String(Number(listing.price).toFixed(2))), listing.currency || "AED")} ${PRICE_UNIT[listing.price_unit] || ""}`; } catch { return `${listing.price} ${listing.currency || ""}`; }
}

export default async function ProductsPage() {
  const context = await getBusinessContext();
  if (context.status !== "ready") return null;
  const products = await getProducts();

  return (
    <main id="main-content" className="workspace-main">
      <section className="workspace-hero">
        <div>
          <span className="eyebrow-chip">{context.active.name}</span>
          <h1>Products.</h1>
          <p>Your own catalog. TileLoop does not copy products or prices between organisations. In this early stage, TileLoop loads the first catalogs from your price list; owners can add single products below.</p>
        </div>
        <div className="workspace-count"><strong>{products.length}</strong><span>Products</span></div>
      </section>

      {products.length ? (
        <div className="takeoff-table-wrap">
          <table className="takeoff-table">
            <thead><tr><th>Product</th><th>Size (mm)</th><th>Carton</th><th>Price</th><th>Stock</th><th>Source</th></tr></thead>
            <tbody>
              {products.map((product) => (
                <tr key={product.id}>
                  <td><strong>{[product.brand, product.name].filter(Boolean).join(" · ") || product.product_code}</strong><br /><small>{product.product_code}</small></td>
                  <td>{Number(product.actual_width_mm ?? product.nominal_width_mm)} × {Number(product.actual_height_mm ?? product.nominal_height_mm)}{product.actual_width_mm == null && <><br /><small>nominal</small></>}</td>
                  <td>{product.carton_output_enabled ? `${product.pieces_per_carton} pcs` : <small>tiles only</small>}</td>
                  <td>{price(product.listing)}</td>
                  <td>{product.listing?.stock_quantity != null ? <>{Number(product.listing.stock_quantity)} {product.listing.stock_unit}<br /><small>as of {new Date(product.listing.stock_as_of).toLocaleDateString("en-GB")}</small></> : <small>not stated</small>}</td>
                  <td>{VERIFICATION[product.verification_status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="empty-projects"><span className="field-kicker">No products yet</span><h2>Your catalog is empty</h2><p>TileLoop loads the first catalog from your price list as a CSV. Owners can also add a product by hand below.</p></div>}

      {context.isOwner && <AddProductForm currency={context.active.currency} />}
    </main>
  );
}
