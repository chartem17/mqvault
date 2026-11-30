"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Ban, CheckCircle2, Clock, Crosshair, Eye, Gauge, Pencil, RotateCcw, ShieldCheck } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { Button, Input, Panel } from "@/components/ui/primitives";
import { Checkbox } from "@/components/ui/checkbox";
import { DEFAULT_PLAYBOOK, sanitizePlaybook, type PlaybookConfig } from "@/lib/playbook/config";
import { msg } from "@/lib/i18n/core";

/** Entry model and trade management: the trader's own words, no numbers to edit. */
const ENTRY_MODEL = [
  msg("1H/4H context: order flow direction and a target."),
  msg("Context POI: an FVG, a swing or a compression, fully swept."),
  msg("Liquidity taken beyond a fractal."),
  msg("Reaction with an imbalance (FVG)."),
  msg("BOS: a candle body closes beyond the fractal on M5/M15."),
  msg("Limit order on the test of this FVG. M3 only refines the FVG of an already valid M5/M15 setup — looking on M3 for a model that M5 does not show is forbidden."),
  msg("Stop beyond the extreme of the sweep. Target — a specific level."),
];
const FRACTAL = msg("Fractal: 3 candles, the middle one has its extreme beyond both neighbours; confirmed after the 3rd candle closes. If a neighbour has an equal high/low — check the higher timeframe.");
const MANAGEMENT = [
  msg("Stop or take profit. Partial closes — rarely."),
  msg("Break-even only after 1–1.5R and when the price is in a problem zone (opposite POI or level)."),
  msg("The target is never moved further during the trade."),
  msg("Stagnation (temporary rule): hold to the stop or the target, do not close at zero by hand; tag such trades “stagnation”."),
];

/** One rule group as a card: icon, title, content. */
function RuleCard({ icon, title, children, className = "" }: { icon: ReactNode; title: string; children: ReactNode; className?: string }) {
  return <Panel className={`space-y-4 p-5 ${className}`}>
    <h3 className="m-0 flex items-center gap-2.5 text-sm font-semibold"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">{icon}</span>{title}</h3>
    {children}
  </Panel>;
}
/** A big number with its meaning: the limits a trader checks at a glance. */
function KeyNumber({ value, label, tone = "" }: { value: string; label: string; tone?: string }) {
  return <div className="rounded-xl border border-border bg-background/40 p-3"><div className={`text-xl font-semibold tabular-nums ${tone}`}>{value}</div><div className="mt-1 text-xs leading-snug text-muted-foreground">{label}</div></div>;
}
const Checks = ({ items, icon = <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> }: { items: string[]; icon?: ReactNode }) =>
  <ul className="m-0 space-y-2.5 p-0 text-sm leading-relaxed">{items.map(item => <li key={item} className="flex list-none gap-2.5">{icon}<span>{item}</span></li>)}</ul>;

type NumberKey = "maxTradesPerDay" | "maxLossesPerDay" | "baseRiskPct" | "reducedRiskPct" | "lossesToReduce" | "winsToRestore" | "maxRiskPct" | "minRR" | "breakevenR";
const NUMBER_FIELDS: { key: NumberKey; label: string; step: number }[] = [
  { key: "maxTradesPerDay", label: msg("Trades per day"), step: 1 },
  { key: "maxLossesPerDay", label: msg("Stops per day before the block"), step: 1 },
  { key: "baseRiskPct", label: msg("Base risk, %"), step: 0.05 },
  { key: "reducedRiskPct", label: msg("Reduced risk, %"), step: 0.05 },
  { key: "lossesToReduce", label: msg("Losses in a row to reduce"), step: 1 },
  { key: "winsToRestore", label: msg("Wins at reduced risk to restore"), step: 1 },
  { key: "maxRiskPct", label: msg("Maximum risk for exceptions, %"), step: 0.05 },
  { key: "minRR", label: msg("Minimum RR"), step: 0.1 },
  { key: "breakevenR", label: msg("Break-even below |R|"), step: 0.05 },
];

/** Every rule of the trading system, readable, with its numbers taken from the one stored config. */
export function PlaybookRules({ config, onSave }: { config: PlaybookConfig; onSave: (next: PlaybookConfig | null) => void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(config);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- resets local form/selection state when its input changes
  useEffect(() => { if (!editing) setDraft(config); }, [config, editing]);

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="m-0 text-sm text-muted-foreground">{t("All times on the {zone} clock.", { zone: config.timezone })}</p>
      {!editing && <Button size="sm" variant="secondary" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" aria-hidden="true" />{t("Edit numbers")}</Button>}
    </div>

    {editing && <form className="space-y-5 rounded-2xl border border-border p-4" onSubmit={event => { event.preventDefault(); onSave(sanitizePlaybook(draft)); setEditing(false); }}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {NUMBER_FIELDS.map(field => <label key={field.key} className="space-y-1"><span className="text-xs text-muted-foreground">{t(field.label)}</span>
          <Input type="number" step={field.step} value={draft[field.key]} onChange={event => setDraft(current => ({ ...current, [field.key]: Number(event.target.value) }))} /></label>)}
      </div>
      <fieldset className="m-0 space-y-3 border-0 p-0">
        <legend className="mb-2 text-xs text-muted-foreground">{t("Trading windows")}</legend>
        {draft.windows.map((window, index) => <div key={window.id} className="grid grid-cols-[minmax(0,1fr)_6.5rem_6.5rem] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_auto]">
          <span className="truncate text-sm">{t(window.label)}</span>
          <Input type="time" aria-label={t("Start")} value={window.start} onChange={event => setDraft(current => ({ ...current, windows: current.windows.map((item, i) => i === index ? { ...item, start: event.target.value } : item) }))} />
          <Input type="time" aria-label={t("End")} value={window.end} onChange={event => setDraft(current => ({ ...current, windows: current.windows.map((item, i) => i === index ? { ...item, end: event.target.value } : item) }))} />
          <label className="col-span-3 flex items-center gap-2 text-sm sm:col-span-1"><Checkbox checked={window.entries} onChange={event => setDraft(current => ({ ...current, windows: current.windows.map((item, i) => i === index ? { ...item, entries: event.target.checked } : item) }))} />{t("Entries")}</label>
        </div>)}
      </fieldset>
      <div className="flex flex-wrap justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={() => setDraft(DEFAULT_PLAYBOOK)}><RotateCcw className="h-4 w-4" aria-hidden="true" />{t("Defaults")}</Button>
        <div className="flex gap-3"><Button variant="secondary" onClick={() => setEditing(false)}>{t("Cancel")}</Button><Button type="submit">{t("Save")}</Button></div>
      </div>
    </form>}

    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <KeyNumber value={String(config.maxTradesPerDay)} label={t("Trades per day")} />
      <KeyNumber value={String(config.maxLossesPerDay)} label={t("Stops per day before the block")} tone="text-red" />
      <KeyNumber value={`${config.baseRiskPct}%`} label={t("Base risk, %")} />
      <KeyNumber value={`${config.reducedRiskPct}%`} label={t("Reduced risk, %")} tone="text-gold" />
      <KeyNumber value={`1:${config.minRR}`} label={t("Minimum RR")} />
      <KeyNumber value={`< ${config.breakevenR}R`} label={t("Break-even below |R|")} />
    </div>

    <div className="grid gap-4 lg:grid-cols-2">
      <RuleCard icon={<Clock className="h-4 w-4" />} title={t("Trading windows")}>
        <ul className="m-0 space-y-2 p-0">{config.windows.map(window => <li key={window.id} className={`flex list-none items-center gap-3 rounded-xl border px-3 py-2.5 text-sm ${window.entries ? "border-primary/30 bg-primary/5" : "border-border bg-background/40 text-muted-foreground"}`}>
          <span className="shrink-0 font-mono text-xs tabular-nums">{window.start}–{window.end}</span>
          <span className="min-w-0 flex-1 truncate">{t(window.label)}</span>
          {window.entries ? <span className="shrink-0 text-xs text-primary">{t("Entries")}</span> : <Eye className="h-4 w-4 shrink-0" aria-label={t("no entries")} />}
        </li>)}</ul>
        <p className="m-0 flex gap-2 text-xs leading-relaxed text-muted-foreground"><Ban className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red" aria-hidden="true" />{t("After the last window — no new entries. Evening and night are forbidden.")}</p>
      </RuleCard>

      <RuleCard icon={<Gauge className="h-4 w-4" />} title={t("Daily limits")}>
        <Checks items={[t("At most {count} trades a day.", { count: config.maxTradesPerDay }), t("{count} stops in a day — trading is blocked until the next day.", { count: config.maxLossesPerDay })]} icon={<Ban className="mt-0.5 h-4 w-4 shrink-0 text-red" aria-hidden="true" />} />
        <h4 className="m-0 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Risk")}</h4>
        <ol className="m-0 flex flex-wrap items-center gap-2 p-0 text-xs">
          <li className="list-none rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1.5 tabular-nums">{t("Base risk {pct}%.", { pct: config.baseRiskPct })}</li>
          <li className="list-none text-muted-foreground" aria-hidden="true">→</li>
          <li className="list-none rounded-lg border border-gold/40 bg-gold/10 px-2.5 py-1.5 tabular-nums">{t("{count} losses in a row → {pct}%.", { count: config.lossesToReduce, pct: config.reducedRiskPct })}</li>
          <li className="list-none text-muted-foreground" aria-hidden="true">→</li>
          <li className="list-none rounded-lg border border-border bg-background/40 px-2.5 py-1.5 tabular-nums">{t("Back to {base}% after {count} winning trades at {reduced}%.", { base: config.baseRiskPct, count: config.winsToRestore, reduced: config.reducedRiskPct })}</li>
        </ol>
        <Checks items={[
          t("Risk above {pct}% only as an add-on (the main position is already at break-even) or for metals because of lot limits. Such trades carry a flag.", { pct: config.baseRiskPct }),
          t("No 0.7% or 0.5% entries “because I am not sure”: the checklist is not passed — there is no trade."),
        ]} />
      </RuleCard>

      <RuleCard icon={<Crosshair className="h-4 w-4" />} title={t("Entry model")}>
        <ol className="m-0 space-y-2.5 p-0 text-sm leading-relaxed">{[...ENTRY_MODEL.map(item => t(item)), t("RR at least {min}.", { min: config.minRR })].map((item, index) => <li key={item} className="flex list-none gap-3">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-primary/40 text-xs font-semibold tabular-nums text-primary">{index + 1}</span><span className="pt-0.5">{item}</span>
        </li>)}</ol>
        <p className="m-0 rounded-xl border border-border bg-background/40 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">{t(FRACTAL)}</p>
      </RuleCard>

      <RuleCard icon={<ShieldCheck className="h-4 w-4" />} title={t("Trade management")}>
        <Checks items={MANAGEMENT.map(item => t(item))} />
      </RuleCard>
    </div>
  </div>;
}
