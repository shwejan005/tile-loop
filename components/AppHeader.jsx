import Link from "next/link";
import { signOutAction } from "../app/actions/auth.js";
import BrandGlyph from "./BrandGlyph.jsx";
import NavLink from "./NavLink.jsx";

export default function AppHeader({ email = "", tone = "light" }) {
  return (
    <header className={`topbar app-topbar${tone === "dark" ? " is-dark" : ""}`}>
      <Link href={email ? "/dashboard" : "/"} className="brand" aria-label="TileLoop home">
        <BrandGlyph />
        <span>TileLoop</span>
      </Link>
      {email ? (
        <nav className="account-nav" aria-label="Account navigation">
          <NavLink href="/dashboard">Projects</NavLink>
          <NavLink href="/evaluation" className="nav-secondary">Evaluation</NavLink>
          <NavLink href="/field" plain className="nav-secondary">Field planner</NavLink>
          <NavLink href="/account">Account</NavLink>
          <span className="account-email">{email}</span>
          <form action={signOutAction}><button className="header-button is-quiet" type="submit">Sign out</button></form>
        </nav>
      ) : (
        <nav className="account-nav" aria-label="Account navigation">
          <NavLink href="/demo" className="nav-secondary">Demo</NavLink>
          <NavLink href="/field" plain className="nav-secondary">Field planner</NavLink>
          <NavLink href="/login">Sign in</NavLink>
          <Link className="header-button" href="/signup"><span>Create <span className="hide-narrow">installer </span>account</span></Link>
        </nav>
      )}
    </header>
  );
}
