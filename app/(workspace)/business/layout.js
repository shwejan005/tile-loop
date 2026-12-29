import Link from "next/link";
import { getBusinessContext } from "../../../lib/business/context.js";
import { switchOrganisationAction } from "../../actions/business.js";
import NavLink from "../../../components/NavLink.jsx";

export const metadata = { title: { default: "Business", template: "%s | TileLoop Business" } };

export default async function BusinessLayout({ children }) {
  const context = await getBusinessContext();
  if (context.status !== "ready") {
    return (
      <main id="main-content" className="workspace-main">
        <section className="workspace-hero">
          <div>
            <span className="eyebrow-chip">TileLoop Business</span>
            <h1>Business is not set up for this account.</h1>
            <p>TileLoop Business is an early-stage quoting tool that TileLoop switches on for each organisation by hand while it is tested with its first sellers. Your installer projects are unaffected.</p>
          </div>
        </section>
        <Link className="back-link" href="/dashboard">Back to your projects</Link>
      </main>
    );
  }

  const { active, organisations, isOwner } = context;
  return (
    <div className="business-shell">
      <div className="business-bar">
        <div className="business-org">
          <span className="field-kicker">TileLoop Business</span>
          <strong>{active.name}</strong>
          <span className="business-role">{{ owner: "Owner", staff: "Sales", warehouse: "Warehouse" }[context.role] || "Member"}</span>
        </div>
        <nav aria-label="Business navigation" className="business-nav">
          <NavLink href="/business" exact>Overview</NavLink>
          {context.canSell && <NavLink href="/business/projects">Projects</NavLink>}
          {context.canSell && <NavLink href="/business/quotes" exact>Quotes</NavLink>}
          {context.canSell && <NavLink href="/business/quotes/new">New quote</NavLink>}
          {context.canSell && <NavLink href="/business/orders">Orders</NavLink>}
          <NavLink href="/business/products">Products</NavLink>
          <NavLink href="/business/stock">Stock</NavLink>
          <NavLink href="/business/settings">Settings</NavLink>
          {context.isOwner && <NavLink href="/business/activity">Activity</NavLink>}
        </nav>
        {organisations.length > 1 && (
          <form action={switchOrganisationAction} className="business-switch">
            <label htmlFor="organizationId" className="field-kicker">Organisation</label>
            <select id="organizationId" name="organizationId" className="text-control" defaultValue={active.id}>
              {organisations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
            </select>
            <button className="header-button is-quiet" type="submit">Switch</button>
          </form>
        )}
      </div>
      {children}
    </div>
  );
}
