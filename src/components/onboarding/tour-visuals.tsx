"use client";

import type { ReactNode } from "react";
import { BookOpen, Check, FileSpreadsheet, Home, LayoutDashboard, ListChecks, X } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import type { TourVisual } from "@/lib/onboarding/tour";

/**
 * Small example pictures for the welcome tour: made-up numbers that show how a thing works,
 * not the user's data. Colours come from the theme tokens.
 */
const Frame = ({ children, caption }: { children: ReactNode; caption?: string }) =>
  <figure className="m-0 mt-3 rounded-xl border border-border bg-background/60 p-3">
    {children}
    {caption && <figcaption className="mt-2 text-[11px] leading-4 text-muted-foreground">{caption}</figcaption>}
  </figure>;
const Chip = ({ children, tone = "" }: { children: ReactNode; tone?: string }) =>
  <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] tabular-nums ${tone || "border-border bg-card text-muted-foreground"}`}>{children}</span>;
const GREEN = "border-green/40 bg-green/10 text-green", RED = "border-red/30 bg-red/10 text-red", GOLD = "border-gold/40 bg-gold/10 text-gold";

function Sections() {
  const { t } = useI18n();
  const items = [{ icon: Home, label: t("Home") }, { icon: LayoutDashboard, label: t("Overview") }, { icon: BookOpen, label: t("Journal") }, { icon: ListChecks, label: t("Playbook") }];
  return <Frame caption={t("Every section has its job; the highlighted menu is where they live.")}>
    <div className="grid grid-cols-4 gap-2">{items.map(({ icon: Icon, label }) => <div key={label} className="flex flex-col items-center gap-1.5 rounded-lg border border-border bg-card px-1 py-2 text-[11px]"><Icon className="h-4 w-4 text-primary" aria-hidden="true" />{label}</div>)}</div>
  </Frame>;
}

function Clocks() {
  const { t } = useI18n();
  // Same instant on two clocks: why "today" can differ between you and your broker.
  return <Frame caption={t("Example: a trade at 23:30 your time is already the next day on a broker clock that runs 1 hour ahead.")}>
    <div className="grid grid-cols-2 gap-2 text-center">
      <div className="rounded-lg border border-border bg-card p-2"><div className="text-[11px] text-muted-foreground">{t("Your time")}</div><div className="text-lg font-semibold tabular-nums">23:30</div><div className="text-[11px] text-muted-foreground">{t("Monday")}</div></div>
      <div className="rounded-lg border border-primary/40 bg-primary/5 p-2"><div className="text-[11px] text-muted-foreground">{t("Broker time")}</div><div className="text-lg font-semibold tabular-nums">00:30</div><div className="text-[11px] text-primary">{t("Tuesday")}</div></div>
    </div>
  </Frame>;
}

function Import() {
  const { t } = useI18n();
  const rows = [{ s: "EURUSD", r: "+2.1R", tone: "text-green" }, { s: "XAUUSD", r: "−1.0R", tone: "text-red" }, { s: "GBPUSD", r: "+0.05R", tone: "text-muted-foreground" }];
  return <Frame caption={t("A broker report becomes journal rows; a trade that is already there is skipped.")}>
    <div className="flex items-center gap-2">
      <div className="flex w-16 shrink-0 flex-col items-center gap-1 rounded-lg border border-border bg-card p-2 text-[11px]"><FileSpreadsheet className="h-5 w-5 text-primary" aria-hidden="true" />CSV</div>
      <span className="text-muted-foreground" aria-hidden="true">→</span>
      <ul className="m-0 flex-1 space-y-1 p-0">
        {rows.map(row => <li key={row.s} className="flex list-none justify-between rounded-md border border-border bg-card px-2 py-1 text-[11px]"><span>{row.s}</span><span className={`tabular-nums ${row.tone}`}>{row.r}</span></li>)}
        <li className="flex list-none justify-between rounded-md border border-dashed border-border px-2 py-1 text-[11px] text-muted-foreground line-through"><span>EURUSD</span><span>{t("duplicate")}</span></li>
      </ul>
    </div>
  </Frame>;
}

function Review() {
  const { t } = useI18n();
  return <Frame caption={t("A reviewed trade: what you saw, how you felt, what went wrong — and the chart.")}>
    <div className="rounded-lg border border-border bg-card p-2.5">
      <div className="flex items-center justify-between text-xs"><span className="font-semibold">EURUSD · Long</span><span className="tabular-nums text-green">+2.10R</span></div>
      <div className="mt-2 h-10 rounded-md bg-[linear-gradient(135deg,transparent_45%,color-mix(in_oklab,var(--color-primary)_35%,transparent)_46%,transparent_48%)] bg-secondary/60" aria-hidden="true" />
      <div className="mt-2 flex flex-wrap gap-1"><Chip>{t("Setup")}: {t("Pullback")}</Chip><Chip>{t("Emotion")}: {t("Calm")}</Chip><Chip tone={GOLD}>{t("Mistake")}: {t("early entry")}</Chip></div>
    </div>
  </Frame>;
}

function RScale() {
  const { t } = useI18n();
  // −1R … +3R scale with the break-even band in the middle.
  const at = (r: number) => `${((r + 1) / 4) * 100}%`;
  return <Frame caption={t("Risk 50$ → a −50$ stop is −1R, +100$ is +2R. 6 wins, 4 losses, 2 at break-even → win rate 60%, break-even 17%.")}>
    <div className="relative mx-2 mt-5 h-2 rounded-full bg-[linear-gradient(90deg,var(--color-red),color-mix(in_oklab,var(--color-muted-foreground)_50%,transparent)_25%,var(--color-green)_50%,var(--color-green))]">
      <span className="absolute -top-1 h-4 w-3 -translate-x-1/2 rounded-sm border border-border bg-secondary" style={{ left: at(0) }} title={t("Break-even")} />
      {[{ r: -1, label: "−1R", tone: "text-red" }, { r: 0, label: "0", tone: "text-muted-foreground" }, { r: 2, label: "+2R", tone: "text-green" }, { r: 3, label: "+3R", tone: "text-green" }].map(mark => <span key={mark.r} className={`absolute -top-5 -translate-x-1/2 text-[11px] tabular-nums ${mark.tone}`} style={{ left: at(mark.r) }}>{mark.label}</span>)}
    </div>
    <div className="mt-3 flex flex-wrap gap-1"><Chip tone={GREEN}>{t("6 wins")}</Chip><Chip tone={RED}>{t("4 losses")}</Chip><Chip>{t("2 break-even")}</Chip><Chip tone="border-primary/40 bg-primary/10 text-primary">{t("Win rate")} 6 ÷ (6 + 4) = 60%</Chip></div>
  </Frame>;
}

function Outcomes() {
  const { t } = useI18n();
  const bars = [{ l: "−1R", v: 9, c: "var(--color-red)" }, { l: "<0", v: 3, c: "color-mix(in oklab, var(--color-red) 55%, transparent)" }, { l: t("BE"), v: 4, c: "var(--color-muted-foreground)" }, { l: "0–1", v: 2, c: "color-mix(in oklab, var(--color-green) 55%, transparent)" }, { l: "1–2", v: 3, c: "var(--color-green)" }, { l: "2–3", v: 5, c: "var(--color-green)" }, { l: "3+", v: 1, c: "var(--color-green)" }];
  return <Frame caption={t("Left: where trades end. Right: the deepest fall from a peak and the way back.")}>
    <div className="grid grid-cols-[1.4fr_1fr] gap-3">
      <div className="flex h-20 items-end gap-1">{bars.map(bar => <div key={bar.l} className="flex flex-1 flex-col items-center gap-1"><div className="w-full rounded-sm" style={{ height: `${bar.v * 7}px`, background: bar.c }} /><span className="text-[9px] text-muted-foreground">{bar.l}</span></div>)}</div>
      <svg viewBox="0 0 100 60" className="h-20 w-full" aria-hidden="true">
        <polyline points="0,40 15,28 30,20 45,34 55,44 70,36 85,22 100,14" fill="none" stroke="var(--color-primary)" strokeWidth="2" />
        <line x1="30" y1="20" x2="55" y2="44" stroke="var(--color-red)" strokeWidth="1.2" strokeDasharray="3 2" />
        <text x="48" y="56" fontSize="8" fill="var(--color-red)">−8%</text>
      </svg>
    </div>
  </Frame>;
}

function Checklist() {
  const { t } = useI18n();
  const items = [{ text: t("Inside a trading window"), ok: true }, { text: t("Fewer than 2 stops today"), ok: true }, { text: t("Risk by the rule"), ok: true }, { text: t("R:R at least 2"), ok: false }];
  return <Frame caption={t("One point fails → the plan is not saved and the trade is marked off plan.")}>
    <ul className="m-0 space-y-1 p-0">{items.map(item => <li key={item.text} className="flex list-none items-center gap-2 text-xs">{item.ok ? <Check className="h-3.5 w-3.5 text-green" aria-hidden="true" /> : <X className="h-3.5 w-3.5 text-red" aria-hidden="true" />}<span className={item.ok ? "" : "text-red"}>{item.text}</span></li>)}</ul>
    <div className="mt-2"><Chip tone={RED}>{t("Off plan")}</Chip></div>
  </Frame>;
}

function Prop() {
  const { t } = useI18n();
  const rows = [{ label: t("Profit target"), value: "+3.2% / 8%", pct: 40, color: "var(--color-green)" }, { label: t("Max loss room"), value: "6.1% / 8%", pct: 76, color: "var(--color-primary)" }, { label: t("Daily loss room"), value: "1.2% / 4%", pct: 30, color: "var(--color-gold)" }];
  return <Frame caption={t("Example of a 10 000$ challenge: how far you are from the target and from each limit.")}>
    <div className="space-y-2">{rows.map(row => <div key={row.label}><div className="flex justify-between text-[11px]"><span className="text-muted-foreground">{row.label}</span><span className="tabular-nums">{row.value}</span></div><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: `${row.pct}%`, background: row.color }} /></div></div>)}</div>
  </Frame>;
}

const VISUALS: Record<TourVisual, () => ReactNode> = {
  sections: Sections, clocks: Clocks, import: Import, review: Review, "r-scale": RScale, outcomes: Outcomes, checklist: Checklist, prop: Prop,
};

export function TourVisualExample({ kind }: { kind: TourVisual | null }) {
  if (!kind) return null;
  const Visual = VISUALS[kind];
  return <Visual />;
}
