"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// A short first-run walkthrough of the planner. Each stop points at an element
// marked with data-tour="<target>". The page stays usable while it is open:
// the dimmed layer ignores pointer events.

export const TOUR_STORAGE_KEY = "tileloop.tour.planner.v1";

const STOPS = [
  { target: "steps", title: "Work in four steps", body: "Room, tile, layout, then order. Each step asks for one group of measurements. You can jump between steps at any time." },
  { target: "inputs", title: "Enter what you measured", body: "Type room and tile sizes here. Switch units at the top; feet and inches can be typed as 12' 6\". Undo and redo work as you go." },
  { target: "plan", title: "Check the layout", body: "The plan redraws as you type. Select any tile to see its number and size, and switch between the 2D plan and the 3D view." },
  { target: "estimate", title: "Read the estimate", body: "The suggested order includes your buffer and carton rounding. It is a planning estimate, so compare it with your own count before ordering." },
  { target: "exports", title: "Take it to site", body: "Download a PDF plan, a numbered cut list or an order sheet to share with the team." },
  { target: "tour", title: "Need this again?", body: "Replay the tour from this button whenever you like." },
];

const GAP = 12;
const CARD_WIDTH = 360;

function readDone() {
  try { return window.localStorage.getItem(TOUR_STORAGE_KEY) === "done"; } catch { return true; }
}

function markDone() {
  try { window.localStorage.setItem(TOUR_STORAGE_KEY, "done"); } catch { /* storage blocked: the tour simply shows again next time */ }
}

export function usePlannerTour() {
  const [open, setOpen] = useState(false);
  // On a phone the card would cover the form, so the tour opens by itself only on wider screens; the Tour button still replays it.
  useEffect(() => { if (!readDone() && window.matchMedia("(min-width: 900px)").matches) setOpen(true); }, []);
  const start = useCallback(() => setOpen(true), []);
  const close = useCallback(() => { markDone(); setOpen(false); }, []);
  return { open, start, close };
}

export default function PlannerTour({ open, onClose }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const cardRef = useRef(null);
  const stop = STOPS[index];

  useEffect(() => { if (open) setIndex(0); }, [open]);

  const frameRef = useRef(0);
  const measure = useCallback(() => {
    // Scroll events can fire several times a frame; measure once per frame.
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const element = document.querySelector(`[data-tour="${stop.target}"]`);
      setRect(element ? element.getBoundingClientRect() : null);
    });
  }, [stop.target]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const element = document.querySelector(`[data-tour="${stop.target}"]`);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    measure();
    const timer = window.setTimeout(measure, reduce ? 0 : 450);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
      window.clearTimeout(timer);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, stop.target, measure]);

  useEffect(() => { if (open) cardRef.current?.focus(); }, [open, index]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") setIndex((i) => Math.min(i + 1, STOPS.length - 1));
      if (event.key === "ArrowLeft") setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const viewportW = typeof window === "undefined" ? 1200 : window.innerWidth;
  const viewportH = typeof window === "undefined" ? 800 : window.innerHeight;
  const width = Math.min(CARD_WIDTH, viewportW - 24);
  let cardStyle = { width, left: Math.max(12, (viewportW - width) / 2), bottom: 16 };
  if (rect) {
    const left = Math.min(Math.max(12, rect.left), viewportW - width - 12);
    if (viewportH - rect.bottom > 230) cardStyle = { width, left, top: rect.bottom + GAP };
    else if (rect.top > 230) cardStyle = { width, left, bottom: viewportH - rect.top + GAP };
    else if (viewportW - rect.right > width + 2 * GAP) cardStyle = { width, left: rect.right + GAP, top: Math.max(12, rect.top) };
  }
  const last = index === STOPS.length - 1;

  return (
    <div className="tour-layer">
      {rect
        ? <div className="tour-spotlight" style={{ transform: `translate(${rect.left - 6}px, ${rect.top - 6}px)`, width: rect.width + 12, height: rect.height + 12 }} aria-hidden="true" />
        : <div className="tour-dim" aria-hidden="true" />}
      <div ref={cardRef} className="tour-card" style={cardStyle} role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-body" tabIndex={-1}>
        <p className="tour-progress">Tour, {index + 1} of {STOPS.length}</p>
        <h2 id="tour-title">{stop.title}</h2>
        <p id="tour-body">{stop.body}</p>
        <div className="tour-actions">
          <button type="button" className="tour-skip" onClick={onClose}>{last ? "Close" : "Skip tour"}</button>
          <div>
            {index > 0 && <button type="button" className="tour-back" onClick={() => setIndex(index - 1)}>Back</button>}
            <button type="button" className="tour-next" onClick={() => (last ? onClose() : setIndex(index + 1))}>{last ? "Start planning" : "Next"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
