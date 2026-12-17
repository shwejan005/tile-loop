import { ViewTransition } from "react";

// Templates remount on every navigation, so the page content gets a short
// fade-and-rise between routes. The header is named in CSS and stays put.
export default function Template({ children }) {
  return <ViewTransition enter="page-enter" exit="page-exit" default="none">{children}</ViewTransition>;
}
