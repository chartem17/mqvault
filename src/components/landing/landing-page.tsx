"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { BookOpen, ChevronDown, FileSpreadsheet, MonitorDown, PenLine, TrendingUp } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { useCurrentUser } from "@/hooks/use-current-user";
import { LanguageToggle } from "@/components/settings/language-toggle";
import { SiteFooter } from "@/components/layout/site-footer";
import { FOUNDING_PRICE, PLANS } from "@/lib/billing/plans";
import { msg } from "@/lib/i18n/core";
import { EntryGate } from "./entry-gate";
import { trackVisit } from "@/components/analytics/visit";
import { TradeChart } from "./trade-chart";
import { SCENES, sceneR } from "@/lib/landing/trade-scenes";
import "./landing.css";

const WRAP = "mx-auto w-full max-w-6xl px-5 sm:px-8";
const primaryCta = "inline-flex min-h-12 items-center justify-center rounded-2xl bg-primary px-6 text-base font-semibold text-primary-foreground shadow-[0_10px_40px_-10px_var(--color-primary)] transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const quietCta = "inline-flex min-h-12 items-center justify-center rounded-2xl border border-border px-6 text-base hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Adds `lp-seen` once the block scrolls into view: the one orchestrated reveal below the hero. */
function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { node.classList.add("lp-seen"); setSeen(true); observer.disconnect(); } }, { threshold: 0.3 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, seen };
}

/** Counts from 0 to `to` once `run` turns true (instantly with reduced motion). */
function useCountUp(to: number, run: boolean, ms = 1400) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!run) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setValue(to); return; }
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - start) / ms);
      setValue(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [to, run, ms]);
  return value;
}

function Section({ id, title, lead, children, aside }: { id: string; title: string; lead: string; children: ReactNode; aside?: ReactNode }) {
  return <section id={id} aria-labelledby={`${id}-title`} className={`${WRAP} scroll-mt-16 grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14`}>
    <div className="max-w-xl">
      <h2 id={`${id}-title`} className="lp-display m-0 text-3xl sm:text-[2.6rem]">{title}</h2>
      <p className="lp-body mt-5 text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">{lead}</p>
      {aside}
    </div>
    <div className="min-w-0">{children}</div>
  </section>;
}

/* ---------- Numbers: R outcomes ---------- */
// Cumulative R of the 100 example trades (same mix as the bars), as one SVG path in a 400×90 box.
const EQUITY_PATH = (() => {
  const pattern = [2.4, -1, -1, 1.6, -1, 0.05, 2.8, -1, -0.4, 1.2, -1, 2.2, -1, 0.6, 3.4, -1, -1, 0.02, 1.8, -1];
  let sum = 0;
  const points = Array.from({ length: 100 }, (_, i) => (sum += pattern[i % pattern.length]));
  const min = Math.min(0, ...points), max = Math.max(...points);
  return points.map((v, i) => `${i ? "L" : "M"}${((i / 99) * 400).toFixed(1)},${(84 - ((v - min) / (max - min)) * 76).toFixed(1)}`).join(" ");
})();
const OUTCOMES = [
  { label: "−1R", value: 31, tone: "var(--color-red)", note: msg("Full stop") },
  { label: "<0", value: 9, tone: "color-mix(in oklab, var(--color-red) 55%, transparent)", note: msg("Cut early") },
  { label: msg("BE"), value: 12, tone: "var(--color-muted-foreground)", note: msg("Break-even") },
  { label: "0–1R", value: 8, tone: "color-mix(in oklab, var(--color-green) 55%, transparent)", note: "" },
  { label: "1–2R", value: 14, tone: "var(--color-green)", note: "" },
  { label: "2–3R", value: 19, tone: "var(--color-green)", note: "" },
  { label: "3R+", value: 7, tone: "var(--color-green)", note: "" },
];
function NumbersDemo() {
  const { t } = useI18n();
  const { ref, seen } = useSeen<HTMLDivElement>();
  const rate = useCountUp(48, seen);
  const max = Math.max(...OUTCOMES.map(item => item.value));
  return <div ref={ref} className="rounded-[28px] border border-border bg-card/80 p-5 sm:p-7">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><div className="text-sm text-muted-foreground">{t("Win rate")}</div><div className="lp-display text-5xl tabular-nums text-foreground sm:text-6xl">{Math.round(rate)}%</div></div>
      <div className="text-sm leading-6 text-muted-foreground tabular-nums sm:text-right">{t("48 wins ÷ (48 + 40 losses)")}<br />{t("12% of trades closed at break-even")}<br /><span className="text-green">{t("Expectancy +0.41R per trade")}</span></div>
    </div>
    <div className="relative mt-6">
    <span className={`absolute right-0 top-0 text-sm font-semibold text-green transition-opacity duration-700 ${seen ? "opacity-100" : "opacity-0"}`} style={{ transitionDelay: "1.6s" }}>+41R</span>
    <svg viewBox="0 0 400 90" preserveAspectRatio="none" className="h-20 w-full" role="img" aria-label={t("Equity in R over the same 100 trades")}>
      <defs><linearGradient id="lp-eq" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--color-primary)" stopOpacity="0.35" /><stop offset="1" stopColor="var(--color-primary)" stopOpacity="0" /></linearGradient></defs>
      <path className="lp-draw-seen" pathLength={1} d={EQUITY_PATH} fill="none" stroke="var(--color-primary)" strokeWidth="2.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path className={`transition-opacity duration-1000 ${seen ? "opacity-100" : "opacity-0"}`} style={{ transitionDelay: "1.2s" }} d={`${EQUITY_PATH} L400,90 L0,90 Z`} fill="url(#lp-eq)" />
    </svg>
    </div>
    <div className="mt-6 flex h-44 items-end gap-2 sm:gap-3" role="img" aria-label={t("R outcomes of 100 example trades")}>
      {OUTCOMES.map((item, i) => <div key={item.label} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
        <span className="text-xs tabular-nums text-muted-foreground">{item.value}</span>
        <div className="lp-bar w-full rounded-t-lg" style={{ height: `${(item.value / max) * 100}%`, background: item.tone, transitionDelay: `${i * 70}ms` }} />
        <span className="text-[11px] text-muted-foreground">{t(item.label)}</span>
      </div>)}
    </div>
    <p className="mt-4 text-xs text-muted-foreground">{t("100 example trades. A third end at a full stop, and the system still earns: the winners reach 2–3R.")}</p>
  </div>;
}

/* ---------- Tape of example trades under the hero ---------- */
const TAPE = [
  ["EURUSD", 2.4, true], ["XAUUSD", -1, true], ["GBPUSD", -1.3, false], ["US30", 1.9, true], ["GER40", 0.04, true], ["XAUUSD", 3.1, true],
  ["NAS100", -1.6, false], ["EURUSD", -1, true], ["USDJPY", 2.2, true], ["GBPJPY", -1, false], ["EURUSD", 2.6, true], ["XAGUSD", 0.6, false],
] as const;
function TradeTape() {
  const { t } = useI18n();
  const item = ([symbol, r, plan]: typeof TAPE[number], key: string) => <span key={key} className="mx-2 inline-flex items-center gap-2.5 whitespace-nowrap rounded-full border border-border bg-card/70 px-4 py-2 text-sm">
    <span className="font-semibold">{symbol}</span>
    <span className={`tabular-nums ${r >= 0.1 ? "text-green" : r <= -0.1 ? "text-red" : "text-muted-foreground"}`}>{r > 0 ? "+" : ""}{r.toFixed(2)}R</span>
    <span className={`h-1.5 w-1.5 rounded-full ${plan ? "bg-green" : "bg-red"}`} aria-hidden="true" />
    <span className="text-xs text-muted-foreground">{plan ? t("on plan") : t("off plan")}</span>
  </span>;
  // The list twice in a row: the track moves by half its width and loops seamlessly.
  return <div className="lp-tape overflow-hidden border-y border-border/60 py-4" aria-hidden="true">
    <div className="lp-tape-track">{TAPE.map((row, i) => item(row, `a${i}`))}{TAPE.map((row, i) => item(row, `b${i}`))}</div>
  </div>;
}

/* ---------- Journal: a trade opens into its review ---------- */
const TRADES = [
  { id: "a", symbol: "XAUUSD", side: msg("Short"), setup: msg("Liquidity sweep"), emotion: msg("Calm"), mistake: "", note: msg("Waited for the M5 break, entered on the FVG retest.") },
  { id: "b", symbol: "EURUSD", side: msg("Long"), setup: msg("Pullback"), emotion: msg("Impatient"), mistake: msg("Entered before the break"), note: msg("The setup was not finished. Third trade of the day — and the move came right after the stop.") },
  { id: "c", symbol: "GER40", side: msg("Long"), setup: msg("Breakout"), emotion: msg("Neutral"), mistake: "", note: msg("Moved to break-even at 1.27R, the price came back — then ran to the target without me.") },
];
function JournalDemo() {
  const { t } = useI18n();
  const [open, setOpen] = useState("b");
  return <div className="overflow-hidden rounded-[28px] border border-border bg-card/80">
    {TRADES.map(trade => {
      const expanded = open === trade.id;
      const r = sceneR(SCENES[trade.id]);
      const tone = r >= 0.1 ? "text-green" : r <= -0.1 ? "text-red" : "text-muted-foreground";
      return <div key={trade.id} className="border-b border-border last:border-b-0">
        <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? "" : trade.id)} className="flex min-h-14 w-full items-center gap-4 px-5 text-left text-sm hover:bg-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
          <span className="w-20 font-semibold">{trade.symbol}</span>
          <span className="w-14 text-muted-foreground">{t(trade.side)}</span>
          <span className="hidden flex-1 text-muted-foreground sm:block">{t(trade.setup)}</span>
          <span className={`ml-auto tabular-nums font-semibold ${tone}`}>{r > 0 ? "+" : ""}{r.toFixed(2)}R</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {expanded && <div className="grid gap-4 px-5 pb-5 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="lp-grain h-48 rounded-xl border border-border bg-background/60 p-1.5"><TradeChart scene={SCENES[trade.id]} /></div>
          <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{t("Setup")}</dt><dd className="m-0">{t(trade.setup)}</dd>
            <dt className="text-muted-foreground">{t("Emotion")}</dt><dd className="m-0">{t(trade.emotion)}</dd>
            <dt className="text-muted-foreground">{t("Mistake")}</dt><dd className={`m-0 ${trade.mistake ? "text-gold" : "text-muted-foreground"}`}>{trade.mistake ? t(trade.mistake) : t("none")}</dd>
            <dt className="text-muted-foreground">{t("Note")}</dt><dd className="m-0 leading-6">{t(trade.note)}</dd>
          </dl>
        </div>}
      </div>;
    })}
  </div>;
}

/* ---------- Prop: drag today's result, watch the room ---------- */
function PropDemo() {
  const { t } = useI18n();
  const [today, setToday] = useState(0.8);
  const [touched, setTouched] = useState(false);
  const { ref, seen } = useSeen<HTMLDivElement>();
  // When the block is first seen, the day slides from a good start into a −2.6% day by itself: the limits react.
  useEffect(() => {
    if (!seen || touched || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const p = Math.min(1, (now - start) / 2200);
      setToday(Number((0.8 - 3.4 * (1 - Math.pow(1 - p, 3))).toFixed(1)));
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [seen, touched]);
  const start = 10_000, startOfDay = 10_240, dailyLimit = 0.04 * startOfDay, floor = start * 0.92;
  const todayMoney = (today / 100) * startOfDay;
  const balance = startOfDay + todayMoney;
  const dailyRoom = dailyLimit + Math.min(0, todayMoney);
  const maxRoom = balance - floor;
  const target = start * 1.08;
  const money = (value: number) => `${value < 0 ? "−" : ""}${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 0 })}$`;
  const rows = [
    { label: t("Profit target 8%"), value: balance >= target ? t("reached") : t("{amount} to go", { amount: money(target - balance) }), pct: Math.min(100, Math.max(0, ((balance - start) / (target - start)) * 100)), color: "var(--color-green)" },
    { label: t("Daily loss 4% of the start-of-day balance"), value: dailyRoom <= 0 ? t("limit hit") : t("{amount} of room", { amount: money(dailyRoom) }), pct: Math.max(0, (dailyRoom / dailyLimit) * 100), color: dailyRoom / dailyLimit < 0.35 ? "var(--color-red)" : "var(--color-gold)" },
    { label: t("Max loss 8% (static)"), value: t("{amount} of room", { amount: money(maxRoom) }), pct: Math.max(0, (maxRoom / (start - floor)) * 100), color: "var(--color-primary)" },
  ];
  return <div ref={ref} className="rounded-[28px] border border-border bg-card/80 p-5 sm:p-7">
    <div className="flex items-baseline justify-between text-sm"><span className="text-muted-foreground">{t("10 000$ challenge · balance")}</span><span className="lp-display text-2xl tabular-nums">{money(balance)}</span></div>
    <div className="mt-6 space-y-5">{rows.map(row => <div key={row.label}>
      <div className="flex justify-between gap-3 text-sm"><span className="text-muted-foreground">{row.label}</span><span className="tabular-nums">{row.value}</span></div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full transition-[width] duration-150" style={{ width: `${row.pct}%`, background: row.color }} /></div>
    </div>)}</div>
    <label className="mt-8 block text-sm">
      <span className="flex justify-between"><span className="text-muted-foreground">{t("Today's result — drag it")}</span><span className={`tabular-nums font-semibold ${today >= 0 ? "text-green" : "text-red"}`}>{today > 0 ? "+" : ""}{today.toFixed(1)}%</span></span>
      <input type="range" min={-5} max={3} step={0.1} value={today} onChange={event => { setTouched(true); setToday(Number(event.target.value)); }} className="mt-3 w-full accent-[var(--color-primary)]" />
    </label>
  </div>;
}

/* ---------- Ways trades come in ---------- */
function WaysIn() {
  const { t } = useI18n();
  const ways = [
    { icon: MonitorDown, title: t("MT5 Bridge"), text: t("A small program on your PC sends closed trades by itself. Read-only: it cannot trade or move money.") },
    { icon: FileSpreadsheet, title: t("CSV from the broker"), text: t("Export the history, drop the file. Trades already in the journal are skipped.") },
    { icon: PenLine, title: t("By hand"), text: t("Entry in your broker's clock, stop, target — risk and R are counted for you.") },
  ];
  return <section aria-labelledby="ways-title" className={`${WRAP} py-12 sm:py-16`}>
    <h2 id="ways-title" className="lp-display m-0 max-w-3xl text-3xl sm:text-[2.6rem]">{t("Your trades get in without retyping")}</h2>
    <div className="mt-12 grid gap-px overflow-hidden rounded-[28px] border border-border bg-border md:grid-cols-3">
      {ways.map(way => <div key={way.title} className="bg-card/90 p-6 sm:p-8">
        <way.icon className="h-6 w-6 text-primary" aria-hidden="true" />
        <h3 className="mt-5 text-lg font-semibold">{way.title}</h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{way.text}</p>
      </div>)}
    </div>
  </section>;
}

/* ---------- Pricing ---------- */
/** Founding places left, read once from the public endpoint; null while unknown. */
function useFoundingLeft() {
  const [places, setPlaces] = useState<{ left: number; limit: number } | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/billing/founding").then(response => (response.ok ? response.json() : null)).then(body => { if (alive && body && typeof body.left === "number") setPlaces({ left: body.left, limit: body.limit }); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return places;
}

function Pricing({ cta }: { cta: Cta }) {
  const { t } = useI18n();
  const places = useFoundingLeft();
  const core = [t("Journal, reviews, screenshots"), t("Full statistics in R"), t("Playbook and daily limits"), t("Prop progress"), t("Up to 2 accounts")];
  const pro = [t("Everything in Core"), t("MT5 Bridge: automatic sync"), t("Unlimited accounts"), t("News impact on your trades"), t("Telegram bot"), t("Early access to Edge Lab")];
  return <section id="pricing" aria-labelledby="pricing-title" className={`${WRAP} scroll-mt-16 py-12 sm:py-16`}>
    <h2 id="pricing-title" className="lp-display m-0 text-3xl sm:text-[2.6rem]">{t("30 days of Pro free. Then pick a plan.")}</h2>
    <p className="lp-body mt-5 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg">{t("No card to start. When the trial ends nothing is deleted: your journal stays readable and exportable.")}</p>
    <div className="mt-12 grid gap-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="rounded-[28px] border border-border bg-card/80 p-7">
        <h3 className="text-lg font-semibold">Core</h3>
        <p className="mt-3"><span className="lp-display text-4xl">{PLANS.core.monthly}$</span> <span className="text-sm text-muted-foreground">{t("/ month")}</span></p>
        <p className="mt-1 text-sm text-muted-foreground">{t("or {price}$ a year", { price: String(PLANS.core.yearly) })}</p>
        <ul className="m-0 mt-6 space-y-2.5 p-0 text-sm">{core.map(item => <li key={item} className="flex list-none gap-2.5"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground" aria-hidden="true" />{item}</li>)}</ul>
      </div>
      <div className="relative overflow-hidden rounded-[28px] border border-primary/50 bg-[linear-gradient(160deg,color-mix(in_oklab,var(--color-primary)_14%,var(--color-card)),var(--color-card)_60%)] p-7">
        <h3 className="text-lg font-semibold">Pro</h3>
        <p className="mt-3"><span className="lp-display text-4xl">{PLANS.pro.monthly}$</span> <span className="text-sm text-muted-foreground">{t("/ month")}</span></p>
        <p className="mt-1 text-sm text-muted-foreground">{t("or {price}$ a year", { price: String(PLANS.pro.yearly) })}</p>
        <ul className="m-0 mt-6 grid gap-2.5 p-0 text-sm sm:grid-cols-2">{pro.map(item => <li key={item} className="flex list-none gap-2.5"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />{item}</li>)}</ul>
        <div className="mt-7 rounded-2xl border border-primary/40 bg-background/40 p-4 text-sm leading-6">
          <span className="font-semibold text-primary">{t("Founding members")}</span>{" "}
          {t("The first {limit} get Pro at the Core price — {monthly}$ a month or {yearly}$ a year, for as long as they stay.", { limit: String(places?.limit ?? 50), monthly: String(FOUNDING_PRICE.monthly), yearly: String(FOUNDING_PRICE.yearly) })}
          {places && <div className="mt-3">
            <div className="flex justify-between text-xs"><span className="text-muted-foreground">{t("Places left")}</span><span className="font-semibold tabular-nums text-primary">{t("{left} of {limit}", { left: String(places.left), limit: String(places.limit) })}</span></div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{ width: `${(places.left / Math.max(1, places.limit)) * 100}%` }} /></div>
          </div>}
        </div>
        <CtaLink cta={cta} where="pricing" className={`${primaryCta} mt-6 w-full sm:w-auto`} />
      </div>
    </div>
  </section>;
}

/* ---------- Calls to action ---------- */
type Cta = { href: string; label: string };
function CtaLink({ cta, where, className }: { cta: Cta; where: string; className: string }) {
  return <Link href={cta.href} className={className} onClick={() => trackVisit("cta_clicked", { kind: where })}>{cta.label}</Link>;
}

/** Early access while sign-up is by invitation: an e-mail goes to the waitlist the owner sends invites from. */
function EarlyAccess() {
  const { t, locale } = useI18n();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<{ status: "idle" | "busy" | "done" | "error"; text?: string }>({ status: "idle" });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state.status === "busy") return;
    setState({ status: "busy" });
    try {
      const response = await fetch("/api/waitlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, locale }) });
      const body = await response.json().catch(() => ({}));
      if (response.ok) { setState({ status: "done" }); trackVisit("waitlist_joined"); }
      else setState({ status: "error", text: body.error ?? "Could not save. Try again later." });
    } catch { setState({ status: "error", text: "Could not save. Try again later." }); }
  }
  return <section id="early-access" aria-labelledby="early-title" className={`${WRAP} scroll-mt-16 py-12 sm:py-16`}>
    <div className="rounded-[28px] border border-primary/40 bg-[linear-gradient(160deg,color-mix(in_oklab,var(--color-primary)_12%,var(--color-card)),var(--color-card)_65%)] p-6 sm:p-10">
      <h2 id="early-title" className="lp-display m-0 max-w-2xl text-3xl sm:text-[2.4rem]">{t("Get early access")}</h2>
      <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground">{t("We are letting traders in by invitation while the first places fill. Leave your e-mail — you get a personal link, 30 days of Pro and a shot at a founding place.")}</p>
      {state.status === "done"
        ? <p role="status" className="mt-6 text-base font-medium text-green">{t("You are on the list. The invite comes to this e-mail.")}</p>
        : <form onSubmit={submit} className="mt-6 flex max-w-xl flex-col gap-3 sm:flex-row">
            <label className="sr-only" htmlFor="early-email">{t("E-mail")}</label>
            <input id="early-email" type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" className="min-h-12 flex-1 rounded-2xl border border-border bg-background/70 px-4 text-base outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/40" />
            <button type="submit" disabled={state.status === "busy"} className={primaryCta}>{t("Get an invite")}</button>
          </form>}
      {state.status === "error" && <p role="alert" className="mt-3 text-sm text-red">{t(state.text ?? "")}</p>}
    </div>
  </section>;
}

/* ---------- FAQ ---------- */
const FAQ = [
  { q: msg("Does it connect to my broker account?"), a: msg("Only to read. MT5 Bridge runs on your own PC with the investor (read-only) password and sends closed trades. Nothing here can place an order or move money.") },
  { q: msg("Who can see my journal?"), a: msg("Only you. Every request is limited to your user on the server and again inside the database.") },
  { q: msg("I trade prop challenges at different firms."), a: msg("Each account has its own rules and its own broker clock: the daily loss follows the firm's day and the balance at its start.") },
  { q: msg("What happens after the trial?"), a: msg("Pick Core or Pro. If you don't, the journal becomes read-only: you can still open, filter and export everything.") },
  { q: msg("How do I pay?"), a: msg("In crypto (USDT) for now; card payments come later.") },
];
function Faq() {
  const { t } = useI18n();
  return <section aria-labelledby="faq-title" className={`${WRAP} grid gap-10 py-12 sm:py-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16`}>
    <h2 id="faq-title" className="lp-display m-0 text-3xl sm:text-[2.6rem]">{t("Questions traders ask first")}</h2>
    <div className="divide-y divide-border border-y border-border">{FAQ.map(item => <details key={item.q} className="group py-1">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 text-base font-medium [&::-webkit-details-marker]:hidden">{t(item.q)}<ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" /></summary>
      <p className="m-0 pb-5 text-sm leading-7 text-muted-foreground">{t(item.a)}</p>
    </details>)}</div>
  </section>;
}

/** The public front page (ADR 0027): what the journal does, shown with working miniatures instead of screenshots. */
export function LandingPage({ signupOpen }: { signupOpen: boolean }) {
  const { t } = useI18n();
  const user = useCurrentUser();
  // Signed in → the journal; open sign-up → the form; closed beta → the early-access form below.
  const cta: Cta = user ? { href: "/", label: t("Open my journal") } : signupOpen ? { href: "/signup", label: t("Start 30 days free") } : { href: "#early-access", label: t("Get early access") };
  // Where the visit came from: the utm_* tags of our own links (instagram, tiktok, an ad campaign…) and the
  // referring site's domain. Only those words are sent — never the full address or anything about the person.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tag = (name: string) => (params.get(name) ?? "").toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40);
    let referrer = "";
    if (document.referrer) { try { const host = new URL(document.referrer).hostname.replace(/^www\./, ""); if (host !== window.location.hostname) referrer = host; } catch { /* no referrer */ } }
    const utm = { utm_source: tag("utm_source"), utm_medium: tag("utm_medium"), utm_campaign: tag("utm_campaign") };
    const tags = Object.fromEntries(Object.entries({ ...utm, referrer }).filter(([, value]) => value));
    // Always "/landing": signed-out visitors usually see it at "/", which is also the address of the signed-in
    // workspace, so the real address would mix the two in the reports.
    trackVisit("page_view", { path: "/landing", source: utm.utm_source || referrer || "direct", ...tags });
  }, []);
  return <div className="lp-body relative">
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/70 backdrop-blur">
      <div className={`${WRAP} flex h-16 items-center justify-between gap-3`}>
        <Link href="/landing" className="flex items-center gap-2.5 font-semibold"><span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/15 text-primary"><TrendingUp className="h-4.5 w-4.5" aria-hidden="true" /></span>Trade Vault</Link>
        <nav aria-label={t("Landing")} className="flex items-center gap-1 sm:gap-2">
          <a href="#pricing" className="hidden rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-foreground sm:inline">{t("Pricing")}</a>
          <LanguageToggle />
          {user ? <Link href="/" className="rounded-lg px-3 py-2 text-sm font-medium text-primary">{t("Open my journal")}</Link>
            : <><Link href="/login" className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-foreground">{t("Sign in")}</Link><CtaLink cta={signupOpen ? { href: "/signup", label: t("Start free") } : { href: "#early-access", label: t("Get early access") }} where="nav" className="hidden rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground sm:inline-flex" /></>}
        </nav>
      </div>
    </header>

    <main>
      {/* Hero: the claim on the left, the gate that proves it on the right */}
      <section aria-labelledby="hero-title" className={`${WRAP} grid items-center gap-12 pb-14 pt-12 sm:pt-16 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-14 lg:pb-16 lg:pt-20`}>
        <div>
          <h1 id="hero-title" className="lp-display m-0 text-[2.4rem] sm:text-5xl xl:text-[4.2rem]">
            <span className="lp-strike">{t("Just one more trade.")}</span><br />{t("Trade by your rules.")}
          </h1>
          <p className="mt-7 max-w-xl text-lg leading-8 text-muted-foreground">{t("A trading journal that knows your rules. It checks every entry against your checklist, counts what each broken rule costs in R, and keeps prop limits in sight.")}</p>
          <div className="mt-9 flex flex-wrap gap-3"><CtaLink cta={cta} where="hero" className={primaryCta} /><a href="#numbers" className={quietCta}>{t("See how it counts")}</a></div>
          <p className="mt-5 text-sm text-muted-foreground">{t("Try the checklist: untick a rule and take the trade anyway.")}</p>
        </div>
        <EntryGate />
      </section>

      <TradeTape />
      <Section id="numbers" title={t("Numbers that don't flatter you")} lead={t("Everything is counted in R from the initial stop. Break-even is its own result, not a hidden win. You see where your trades really end — and whether the system pays.")}>
        <NumbersDemo />
      </Section>

      <Section id="journal" title={t("A journal that remembers why")} lead={t("Setup, emotion, the mistake and the chart sit next to the result. A week later you see the pattern, not just the P&L. Open a trade on the right.")}
        aside={<p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground"><BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />{t("Home reminds you which trades are not reviewed yet.")}</p>}>
        <JournalDemo />
      </Section>

      <Section id="prop" title={t("Prop limits before they hit you")} lead={t("Target, static max loss and the daily limit from the start-of-day balance, on the firm's clock. Facts and distances, no guessing. Move the slider.")}>
        <PropDemo />
      </Section>

      <div className="border-t border-border/60" />
      <WaysIn />
      <div className="border-t border-border/60" />
      <Pricing cta={cta} />
      {!user && !signupOpen && <EarlyAccess />}
      <div className="border-t border-border/60" />
      <Faq />

      <section aria-labelledby="final-title" className={`${WRAP} pb-24 pt-8 text-center sm:pb-32`}>
        <h2 id="final-title" className="lp-display mx-auto m-0 max-w-4xl text-4xl sm:text-6xl">{t("Trade your system. Let the journal keep score.")}</h2>
        <div className="mt-10 flex justify-center"><CtaLink cta={cta} where="final" className={primaryCta} /></div>
      </section>
    </main>
    <SiteFooter />
  </div>;
}
