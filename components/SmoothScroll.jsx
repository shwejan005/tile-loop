"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import "lenis/dist/lenis.css";

// Eased wheel and anchor scrolling, for mouse-and-keyboard desktops only. Touch
// screens keep native momentum scrolling, and weak or reduced-motion devices
// skip it: Lenis runs a frame loop for as long as the page is open, and the
// library is only downloaded when it will be used.
let lenis = null;

export default function SmoothScroll() {
  const pathname = usePathname();

  useEffect(() => {
    const media = (query) => window.matchMedia(query).matches;
    if (media("(prefers-reduced-motion: reduce)") || !media("(hover: hover) and (pointer: fine)")) return undefined;
    if (document.documentElement.classList.contains("perf-lite")) return undefined;
    let cancelled = false;
    const start = () => import("lenis").then(({ default: Lenis }) => {
      if (cancelled) return;
      lenis = new Lenis({ autoRaf: true, anchors: { offset: -16 }, allowNestedScroll: true, lerp: 0.12 });
      document.documentElement.classList.add("has-smooth-scroll");
    });
    const idle = window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: 1500 }) : window.setTimeout(start, 400);
    return () => {
      cancelled = true;
      if (window.cancelIdleCallback && window.requestIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      lenis?.destroy();
      lenis = null;
      document.documentElement.classList.remove("has-smooth-scroll");
    };
  }, []);

  // A new page starts at the top, without easing up from the old position.
  useEffect(() => {
    if (!window.location.hash) lenis?.scrollTo(0, { immediate: true, force: true });
  }, [pathname]);

  return null;
}
