"use client";

import { useEffect } from "react";

// Registers the offline service worker in production builds only; in
// development it would serve stale code while files change.
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return undefined;
    // The worker's first install downloads the whole offline planner, so it waits
    // until the page has loaded and the browser is idle, instead of competing
    // with the page's own scripts on a slow phone connection.
    let timer = 0;
    const register = () => {
      timer = window.setTimeout(install, 2500);
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => {
      window.removeEventListener("load", register);
      window.clearTimeout(timer);
    };
  }, []);
  return null;
}

function install() {
  navigator.serviceWorker.register("/sw.js", { scope: "/" })
    .then(() => navigator.serviceWorker.ready)
    .then((registration) => {
      // Files this page already loaded before the worker took over (such as the
      // plan view, loaded on demand) are handed over so they work offline too.
      const urls = performance.getEntriesByType("resource").map((entry) => entry.name).filter((url) => new URL(url).pathname.startsWith("/_next/static/"));
      registration.active?.postMessage({ type: "cache-urls", urls });
    })
    .catch(() => {});
}
