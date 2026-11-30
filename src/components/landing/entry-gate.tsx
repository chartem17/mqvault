"use client";

import { useMemo, useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { msg } from "@/lib/i18n/core";

/**
 * The hero of the landing page: a working miniature of the Playbook gate. The visitor ticks the pre-entry
 * checklist; a trade on plan or off plan adds a point to the equity line and the discipline score.
 * The outcomes are a fixed made-up sequence — the point is the difference, not luck.
 */
const RULES = [
  { id: "window", label: msg("Inside my trading window"), fail: msg("Outside the trading window") },
  { id: "stops", label: msg("Fewer than 2 stops today"), fail: msg("2 stops today — the day is over") },
  { id: "risk", label: msg("Risk 0.5% by the rule"), fail: msg("Risk is not by the rule") },
  { id: "rr", label: msg("R:R at least 1:2"), fail: msg("R:R below 1:2") },
] as const;
type RuleId = typeof RULES[number]["id"];

// Same seed every visit: a system with an edge on plan, and what impulsive entries usually return.
const ON_PLAN = [2.4, -1, 1.9, -1, 3.1, 0.05, -1, 2.2, -1, 2.6];
const OFF_PLAN = [-1, -1.3, 0.6, -1, -1.6, -1, 0.4, -1.2];
const MAX_POINTS = 10;

type Taken = { r: number; onPlan: boolean };

export function EntryGate() {
  const { t } = useI18n();
  const [checks, setChecks] = useState<Record<RuleId, boolean>>({ window: true, stops: true, risk: true, rr: false });
  const [taken, setTaken] = useState<Taken[]>([]);
  const failing = RULES.find(rule => !checks[rule.id]);
  const onPlan = !failing;
  const verdictKey = `${onPlan}-${failing?.id ?? ""}`;

  const curve = useMemo(() => taken.reduce<(Taken & { total: number })[]>(
    (points, item) => [...points, { ...item, total: points[points.length - 1].total + item.r }],
    [{ r: 0, onPlan: true, total: 0 }],
  ), [taken]);
  const total = curve[curve.length - 1].total;
  const planned = taken.filter(item => item.onPlan).length;

  function enter() {
    if (taken.length >= MAX_POINTS) return;
    const own = taken.filter(item => item.onPlan === onPlan).length;
    const list = onPlan ? ON_PLAN : OFF_PLAN;
    setTaken(current => [...current, { r: list[own % list.length], onPlan }]);
  }

  // Before the first click: the two outcomes of the same ten weeks, drawn once — by the rules and on impulse.
  const ghost = taken.length === 0;
  const cumulative = (list: number[]) => list.slice(0, MAX_POINTS).reduce<number[]>((acc, r) => [...acc, acc[acc.length - 1] + r], [0]);
  const rules = cumulative(ON_PLAN), impulse = cumulative([...OFF_PLAN, -1, 0.5]);
  // Equity line in a 300×110 box, scaled to what has been taken so far (or to both ghost lines).
  const values = ghost ? [...rules, ...impulse] : curve.map(point => point.total);
  const min = Math.min(-2, ...values), max = Math.max(2, ...values);
  const x = (i: number) => 8 + (i * 284) / MAX_POINTS;
  const y = (v: number) => 100 - ((v - min) / (max - min)) * 90;
  const line = (totals: number[]) => totals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const path = line(curve.map(point => point.total));

  return <div className="relative rounded-[28px] border border-border bg-card/90 p-5 shadow-[0_30px_80px_-30px_rgb(0_0_0/0.8)] backdrop-blur sm:p-6">
    {/* The trade about to be taken */}
    <div className="flex items-center justify-between gap-3">
      <div>
        <div className="text-xs text-muted-foreground">{t("Next entry")}</div>
        <div className="mt-0.5 text-lg font-semibold tracking-tight">EURUSD · {t("Long")}</div>
      </div>
      <div className="text-right text-xs text-muted-foreground tabular-nums">{t("Stop 12 pips")}<br />{t("Target 30 pips")}</div>
    </div>

    <ul className="m-0 mt-5 space-y-2 p-0" aria-label={t("Checklist before the entry")}>
      {RULES.map(rule => <li key={rule.id} className="list-none">
        <button type="button" role="checkbox" aria-checked={checks[rule.id]} onClick={() => setChecks(current => ({ ...current, [rule.id]: !current[rule.id] }))}
          className={`flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${checks[rule.id] ? "border-green/30 bg-green/5" : "border-red/40 bg-red/10"}`}>
          <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${checks[rule.id] ? "bg-green/20 text-green" : "bg-red/20 text-red"}`} aria-hidden="true">{checks[rule.id] ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}</span>
          <span className={checks[rule.id] ? "" : "text-red"}>{checks[rule.id] ? t(rule.label) : t(rule.fail)}</span>
        </button>
      </li>)}
    </ul>

    {/* Verdict and the button that takes the trade */}
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
      <span key={verdictKey} role="status" className={`lp-stamp inline-flex rounded-lg border-2 px-3 py-1.5 text-sm font-semibold ${onPlan ? "border-green text-green" : "border-red text-red"}`}>
        {onPlan ? t("On plan — entry allowed") : t("Off plan")}
      </span>
      {taken.length < MAX_POINTS
        ? <button type="button" onClick={enter} className={`min-h-11 rounded-xl px-4 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${onPlan ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border border-red/50 text-red hover:bg-red/10"}`}>
            {onPlan ? t("Take the trade") : t("Take it anyway")}
          </button>
        : <button type="button" onClick={() => setTaken([])} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-sm hover:bg-accent"><RotateCcw className="h-4 w-4" aria-hidden="true" />{t("Start over")}</button>}
    </div>

    {/* What it adds up to */}
    <div className="mt-5 rounded-2xl border border-border bg-background/50 p-3">
      <div className="flex items-baseline justify-between text-xs text-muted-foreground">
        <span>{taken.length ? t("{planned} of {count} trades on plan", { planned: String(planned), count: String(taken.length) }) : t("Tick the rules and take a few trades")}</span>
        <span className={`text-base font-semibold tabular-nums ${total > 0 ? "text-green" : total < 0 ? "text-red" : "text-foreground"}`}>{total > 0 ? "+" : ""}{total.toFixed(2)}R</span>
      </div>
      <svg viewBox="0 0 300 110" className="mt-2 h-auto w-full" role="img" aria-label={t("Equity in R after each trade")}>
        <line x1="8" x2="292" y1={y(0)} y2={y(0)} stroke="currentColor" className="text-border" strokeDasharray="3 4" />
        {ghost ? <>
          <path className="lp-draw" pathLength={1} d={line(rules)} fill="none" stroke="var(--color-green)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          <path className="lp-draw" pathLength={1} d={line(impulse)} fill="none" stroke="var(--color-red)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" opacity="0.85" />
        </> : <path d={path} fill="none" stroke="var(--color-primary)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
        {curve.slice(1).map((point, i) => <circle key={i} className="lp-dot" cx={x(i + 1)} cy={y(point.total)} r="4.5" fill={point.onPlan ? "var(--color-green)" : "var(--color-red)"} />)}
      </svg>
      <div className="flex gap-4 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-green" aria-hidden="true" />{ghost ? t("by the rules {r}", { r: `+${rules[rules.length - 1].toFixed(1)}R` }) : t("on plan")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-red" aria-hidden="true" />{ghost ? t("on impulse {r}", { r: `${impulse[impulse.length - 1].toFixed(1)}R` }) : t("off plan")}</span>
      </div>
    </div>
  </div>;
}
