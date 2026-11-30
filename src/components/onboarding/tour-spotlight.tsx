"use client";

import { useEffect, useState } from "react";

export type Hole = { x: number; y: number; w: number; h: number };
const PAD = 6;
const FIND_FOR_MS = 4000;

function measure(targets: readonly string[]): Hole[] {
  const holes: Hole[] = [];
  for (const id of targets) {
    for (const node of document.querySelectorAll<HTMLElement>(`[data-tour="${id}"]`)) {
      const rect = node.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue; // hidden on this screen size (phone vs desktop nav)
      holes.push({ x: rect.left - PAD, y: rect.top - PAD, w: rect.width + PAD * 2, h: rect.height + PAD * 2 });
      break;
    }
  }
  return holes;
}
const same = (a: Hole[], b: Hole[]) => a.length === b.length && a.every((hole, i) => Math.abs(hole.x - b[i].x) < 1 && Math.abs(hole.y - b[i].y) < 1 && Math.abs(hole.w - b[i].w) < 1 && Math.abs(hole.h - b[i].h) < 1);

/**
 * Finds the elements a tour step talks about (`data-tour` anchors), scrolls the first into view and follows them
 * while the page scrolls or the section loads. Returns their boxes; empty while nothing is on screen.
 */
export function useTourTargets(targets: readonly string[], stepKey: string, align: "center" | "top" = "center"): Hole[] {
  const [holes, setHoles] = useState<Hole[]>([]);
  const ids = targets.join(",");
  useEffect(() => {
    const list = ids ? ids.split(",") : [];
    let frame = 0, scrolled = false;
    const started = performance.now();
    const update = () => {
      frame = 0;
      const next = measure(list);
      setHoles(current => (same(current, next) ? current : next));
      if (!scrolled && next.length) {
        scrolled = true;
        const first = document.querySelector<HTMLElement>(`[data-tour="${list.find(id => document.querySelector(`[data-tour="${id}"]`))}"]`);
        const box = first?.getBoundingClientRect();
        // Phone: the target goes to the top, just under the header, at once (the page is held still while it is shown).
        if (first && box && align === "top" && (box.top < 72 || box.top > window.innerHeight * 0.3) && first.closest("nav") === null) window.scrollTo({ top: Math.max(0, window.scrollY + box.top - 84), behavior: "auto" });
        else if (first && box && align === "center" && (box.top < 80 || box.bottom > window.innerHeight - 80)) first.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    // The section behind the card may still be loading: look again for a few seconds, then only on change.
    const poll = window.setInterval(() => { if (performance.now() - started < FIND_FOR_MS || scrolled) schedule(); }, 250);
    window.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      window.clearInterval(poll); cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      setHoles([]);
    };
  }, [ids, stepKey, align]);
  return holes;
}

/** Dims the page except the highlighted elements and draws a pulsing outline around each. Clicks pass through. */
export function TourSpotlight({ holes }: { holes: Hole[] }) {
  if (!holes.length) return null;
  return <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[45]">
    <svg className="absolute inset-0 h-full w-full">
      <defs><mask id="tour-mask">
        <rect width="100%" height="100%" fill="white" />
        {holes.map((hole, i) => <rect key={i} x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx="14" fill="black" />)}
      </mask></defs>
      <rect width="100%" height="100%" fill="rgb(0 0 0 / 0.55)" mask="url(#tour-mask)" />
    </svg>
    {holes.map((hole, i) => <div key={i} className="tour-ring absolute rounded-[14px] border-2 border-primary transition-[left,top,width,height] duration-300" style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }} />)}
  </div>;
}

/**
 * Holds the page still while a phone shows a highlighted element: iOS repaints the outline late during momentum
 * scrolling, so it would float away from what it marks. Touches inside `[data-tour-bubble]` still work.
 */
export function useHoldScroll(hold: boolean) {
  useEffect(() => {
    if (!hold) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    const stop = (event: TouchEvent) => { if (!(event.target as Element | null)?.closest?.("[data-tour-bubble]")) event.preventDefault(); };
    document.addEventListener("touchmove", stop, { passive: false });
    return () => { root.style.overflow = previous; document.removeEventListener("touchmove", stop); };
  }, [hold]);
}
