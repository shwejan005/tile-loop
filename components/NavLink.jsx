"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// A header link that marks itself as the current page.
export default function NavLink({ href, plain = false, exact = false, className, children }) {
  const pathname = usePathname();
  const current = pathname === href || (!exact && href !== "/" && pathname?.startsWith(`${href}/`));
  const props = { className, "aria-current": current ? "page" : undefined };
  // The field planner is a cacheable offline page, so it is opened with a full load.
  return plain ? <a href={href} {...props}>{children}</a> : <Link href={href} {...props}>{children}</Link>;
}
