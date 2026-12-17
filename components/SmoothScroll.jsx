"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

// Eased wheel and anchor scrolling for the whole app. Skipped for people who
// ask their system for reduced motion; touch keeps the native feel.
let lenis = null;

export default function SmoothScroll() {
  const pathname = usePathname();

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    lenis = new Lenis({ autoRaf: true, anchors: { offset: -16 }, allowNestedScroll: true, lerp: 0.12 });
    document.documentElement.classList.add("has-smooth-scroll");
    return () => {
      lenis.destroy();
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
