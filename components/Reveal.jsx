"use client";

import { useEffect, useRef } from "react";

// Fades its children in once, the first time they scroll into view.
// Without JavaScript, or with reduced motion, the content is simply shown.
export default function Reveal({ as: Tag = "div", delay = 0, className = "", children, ...props }) {
  const ref = useRef(null);

  useEffect(() => {
    document.documentElement.classList.add("js-ready");
    const node = ref.current;
    if (!node) return undefined;
    if (!("IntersectionObserver" in window)) {
      node.classList.add("is-visible");
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      node.classList.add("is-visible");
      observer.disconnect();
    }, { rootMargin: "0px 0px -12% 0px", threshold: 0.15 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return <Tag ref={ref} className={`reveal ${className}`} style={delay ? { "--reveal-delay": `${delay}ms` } : undefined} {...props}>{children}</Tag>;
}
