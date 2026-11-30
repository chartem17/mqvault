"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Sparkles, X } from "lucide-react";
import { useTrades } from "@/hooks/use-trades";
import { useMediaQuery, PHONE_QUERY } from "@/hooks/use-media-query";
import { usePreferences } from "@/components/providers/preferences-provider";
import { useI18n } from "@/components/providers/i18n-provider";
import { Button } from "@/components/ui/primitives";
import { dialogSurface, DIALOG_BACKDROP } from "@/components/ui/dialog-styles";
import { shouldOfferTour, TOUR_STEPS } from "@/lib/onboarding/tour";
import { tabPath } from "@/lib/navigation/workspace-routes";
import { endTourRequest, useTourRequested } from "./tour-request";
import { track } from "@/components/analytics/track";
import { TourSpotlight, useHoldScroll, useTourTargets, type Hole } from "./tour-spotlight";
import { TourVisualExample } from "./tour-visuals";

type Phase = "idle" | "tour" | "ended";

/**
 * First visit: a welcome window that offers a short tour of the site and its metrics, with "Skip".
 * The tour itself is a card in the corner (above the tab bar on a phone) that opens each section behind it,
 * so the user sees what a step describes. The choice is saved in preferences and never offered again.
 */
export function WelcomeTour() {
  const { t } = useI18n();
  const router = useRouter();
  const phone = useMediaQuery(PHONE_QUERY);
  const { preferences, ready, update } = usePreferences();
  const { accounts, trades, loading } = useTrades();
  const [phase, setPhase] = useState<Phase>("idle");
  const requested = useTourRequested();
  const active = phase === "tour" || requested;
  // Offered once to a new workspace, after preferences and the journal have loaded.
  const offer = !active && phase === "idle" && ready && !loading && shouldOfferTour(preferences.tour, accounts.length, trades.length);
  const [index, setIndex] = useState(0);

  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;
  // Phone: a step has two halves — read the text, then "Next" shows the highlighted element with one short line.
  const [showing, setShowing] = useState(false);
  // On entering the second half the hook runs again and brings the target to the top of the screen.
  const holes = useTourTargets(active ? step.targets : [], `${active}-${step.key}-${phone && showing}`, phone ? "top" : "center");
  useHoldScroll(active && phone && showing && holes.length > 0);
  const canShow = phone && Boolean(step.hint) && holes.length > 0;

  const close = useCallback((status: "skipped" | "done") => {
    endTourRequest(); setPhase("ended"); setIndex(0);
    track(status === "done" ? "tour_finished" : "tour_skipped", { step: index });
    if (preferences.tour !== status) update({ tour: status });
  }, [preferences.tour, update, index]);
  /** Moves to a step and opens its section behind the card (only when the step changes, never fighting the user's own navigation). */
  const goTo = useCallback((target: number) => {
    const section = TOUR_STEPS[target]?.section;
    setIndex(target); setShowing(false);
    if (section && window.location.pathname !== tabPath(section)) router.push(tabPath(section), { scroll: false });
  }, [router]);
  const start = useCallback(() => { setPhase("tour"); goTo(0); track("tour_started"); }, [goTo]);
  const next = useCallback(() => {
    if (canShow && !showing) setShowing(true);
    else if (last) close("done");
    else goTo(index + 1);
  }, [canShow, showing, last, close, goTo, index]);
  const back = useCallback(() => {
    if (showing) setShowing(false);
    else if (index > 0) goTo(index - 1);
  }, [showing, goTo, index]);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
      if (event.key === "Escape") close("skipped");
      else if (event.key === "ArrowRight") next();
      else if (event.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, next, back, close]);

  if (offer) return <Dialog.Root open onOpenChange={open => { if (!open) close("skipped"); }}>
    <Dialog.Portal>
      <Dialog.Overlay className={`${DIALOG_BACKDROP} fixed inset-0 z-50`} />
      <Dialog.Content className={dialogSurface("fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 p-6 focus:outline-none")}>
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Sparkles className="h-5 w-5" aria-hidden="true" /></div>
        <Dialog.Title className="mt-4 text-lg font-semibold text-foreground">{t("Welcome to MQVault")}</Dialog.Title>
        <Dialog.Description className="mt-2 text-sm leading-6 text-muted-foreground">{t("Take a short tour: what each section is for and how win rate, R, break-even and prop limits are counted. It takes about two minutes.")}</Dialog.Description>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" type="button" onClick={() => close("skipped")}>{t("Skip")}</Button>
          <Button variant="primary" type="button" autoFocus onClick={start}>{t("Take the tour")}</Button>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">{t("You can take it later in Settings.")}</p>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;

  if (!active) return null;
  const progress = Math.round(((index + 1) / TOUR_STEPS.length) * 100);
  // Desktop: the card moves to the left corner when what it points at sits in the bottom-right quarter.
  const left = !phone && typeof window !== "undefined" && holes.some(hole => hole.x + hole.w > window.innerWidth - 460 && hole.y + hole.h > window.innerHeight * 0.35);
  const place = phone ? "inset-x-3 bottom-[4.75rem] max-h-[72dvh]" : `bottom-6 max-h-[78dvh] w-[420px] ${left ? "left-6 md:left-[17rem]" : "right-6"}`;

  // Phone, second half of a step: only the outline and a small bubble beside it.
  if (phone && showing && holes.length) {
    // Outline several elements only when they fit together in under half the screen; else just the first.
    const all = { top: Math.min(...holes.map(h => h.y)), bottom: Math.max(...holes.map(h => h.y + h.h)) };
    const shown: Hole[] = all.bottom - all.top < window.innerHeight * 0.45 ? holes : holes.slice(0, 1);
    const top = Math.min(...shown.map(h => h.y)), bottom = Math.max(...shown.map(h => h.y + h.h));
    // The bubble goes into the larger free space: under the outline or above it (header ≈ 72 px, tab bar ≈ 84 px).
    const spaceBelow = window.innerHeight - 84 - bottom, spaceAbove = top - 72;
    const position = spaceBelow >= spaceAbove ? { top: Math.min(bottom + 12, window.innerHeight - 84 - 200) } : { bottom: Math.max(window.innerHeight - top + 12, 84) };
    return <>
      <TourSpotlight holes={shown} />
      <section data-tour-bubble role="dialog" aria-modal="false" aria-labelledby="tour-title" className="fixed inset-x-3 z-50 rounded-2xl border border-primary/50 bg-card p-4 shadow-2xl" style={position}>
        <p className="text-xs text-muted-foreground" aria-live="polite">{t("Step {step} of {total}", { step: String(index + 1), total: String(TOUR_STEPS.length) })}</p>
        <h2 id="tour-title" className="mt-1 text-sm font-semibold text-foreground">{t(step.title)}</h2>
        {step.hint && <p className="mt-1 text-sm leading-6 text-muted-foreground">{t(step.hint)}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" size="sm" type="button" onClick={back}>{t("Back")}</Button>
          <Button variant="primary" size="sm" type="button" autoFocus onClick={next}>{last ? t("Finish") : t("Next")}</Button>
        </div>
      </section>
    </>;
  }
  return <>
  {!phone && <TourSpotlight holes={holes} />}
  <section
    role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-body"
    className={`fixed z-50 flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl ${place}`}
  >
    <div className="h-1 bg-secondary"><div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${progress}%` }} /></div>
    <div className="flex items-start justify-between gap-3 px-5 pt-4">
      <p className="text-xs text-muted-foreground" aria-live="polite">{t("Step {step} of {total}", { step: String(index + 1), total: String(TOUR_STEPS.length) })}</p>
      <span className="-mr-1 flex items-center gap-1">
        <button type="button" aria-label={t("Skip tour")} onClick={() => close("skipped")} className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>
      </span>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-2">
      <h2 id="tour-title" className="mt-1 text-base font-semibold text-foreground">{t(step.title)}</h2>
      <p id="tour-body" className="mt-2 text-sm leading-6 text-muted-foreground">{t(step.body)}</p>
      <TourVisualExample kind={step.visual} />
      {step.points.length > 0 && <ul className="mt-3 space-y-2">{step.points.map(point => <li key={point} className="flex gap-2 text-sm leading-6 text-foreground"><span aria-hidden="true" className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span>{t(point)}</span></li>)}</ul>}
    </div>
    <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
      <Button variant="ghost" size="sm" type="button" onClick={() => close("skipped")}>{t("Skip tour")}</Button>
      <div className="flex gap-2">
        {index > 0 && <Button variant="secondary" size="sm" type="button" onClick={back}>{t("Back")}</Button>}
        <Button variant="primary" size="sm" type="button" autoFocus onClick={next}>{last ? t("Finish") : t("Next")}</Button>
      </div>
    </div>
  </section>
  </>;
}
