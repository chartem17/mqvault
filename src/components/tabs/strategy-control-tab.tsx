"use client";
import { useBreakevenR } from "@/hooks/use-breakeven-r";
import { dialogSurface, DIALOG_BACKDROP } from "@/components/ui/dialog-styles";
import { Button, Select } from "@/components/ui/primitives";
import { DateTimeField } from "@/components/ui/date-time-field";
import { ModalPortal } from "@/components/ui/modal-portal";
import { statusTone, impactTone, STRATEGY_SURFACE, StrategyMetricCard as StatCard, StrategySummaryMetric as SummaryMetric } from "@/components/strategy-control/strategy-ui";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { defaultZonedPeriod, isInZonedPeriod } from "@/lib/time/trading-calendar";
import { useTimezone } from "@/components/providers/timezone-provider";
import { ShieldCheck, AlertTriangle, TrendingUp, Target, Scale, X } from "lucide-react";
import { useTrades } from "@/hooks/use-trades";
import { tradeNewsKey, useTradeNews } from "@/hooks/use-trade-news";
import { useStrategies } from "@/hooks/use-strategies";
import { analyzeTrades } from "@/lib/strategy-control/engine";
import { ruleEvaluators, ruleLibrary } from "@/lib/strategy-control/rule-library";
import { PlaybookMigrationCard } from "@/components/strategy-control/playbook-migration-card";
import { Segmented } from "@/components/ui/segmented";
import { usePlaybook } from "@/hooks/use-playbook";
import { PlaybookStatus } from "@/components/playbook/playbook-status";
import { PlanForm } from "@/components/playbook/plan-form";
import { PlaybookRules } from "@/components/playbook/playbook-rules";
import { PlansList } from "@/components/playbook/plans-list";
import { TradeDisciplineList } from "@/components/playbook/trade-discipline";
import { DisciplineMetrics } from "@/components/playbook/discipline-metrics";
import { windowAt } from "@/lib/playbook/engine";
import { assessmentsFromAnalysis, withSystemFacts } from "@/lib/strategy-control/trading-system";

type Section = "rules" | "analysis";
const isSection = (value: unknown): value is Section => value === "rules" || value === "analysis";
import { toStrategyControlTrade } from "@/lib/strategy-control/trade-adapter";
import type { RuleFinding, RuleInstance, StrategyProfile } from "@/lib/strategy-control/types";
import { StrategyBuilder } from "@/components/strategy-control/strategy-builder";
import { ViolationCostPanel } from "@/components/strategy-control/violation-cost-panel";
import { violationCost } from "@/lib/strategy-control/violation-cost";
import { useI18n } from "@/components/providers/i18n-provider";
import { msg, type Vars } from "@/lib/i18n/core";
import { describeRule } from "@/components/strategy-control/custom-rules-editor";
import type { CustomRule } from "@/lib/strategy-control/custom-rules";

type T = (text: string, vars?: Vars) => string;
const CATEGORY: Record<string, string> = { custom: msg("Own rule"), discipline: msg("Discipline"), session: msg("Sessions"), instrument: msg("Instruments"), risk: msg("Risk"), psychology: msg("Psychology"), setup: msg("Entry model") };
const CONFIDENCE: Record<string, string> = { high: msg("high"), medium: msg("medium"), low: msg("low") };

function formatPct(value: number | null | undefined) { return typeof value === "number" && Number.isFinite(value) ? `${value}%` : "—"; }
function formatR(value: number | null | undefined) { return typeof value === "number" && Number.isFinite(value) ? `${value >= 0 ? "+" : ""}${value.toFixed(2)}R` : "—"; }
function dateLabel(value: string) { const [year, month, day] = value.split("-"); return `${day}.${month}.${year}`; }

function metricTone(value: number | null | undefined) { return typeof value !== "number" || value === 0 ? "text-foreground" : value > 0 ? "text-green" : "text-red"; }
function shortId(id: string) { return id.slice(0, 8); }
function formatRuleParams(rule: RuleInstance, t: T) {
  switch (rule.ruleType) {
    case "max_trades_per_day": case "max_losses_per_day": return `(${t("{limit}/day", { limit: String(rule.params.limit) })})`;
    case "allowed_sessions": return `(${((rule.params.sessions as string[]) ?? []).join(", ")})`;
    case "core_instruments": return `(${((rule.params.pairs as string[]) ?? []).join(", ")})`;
    case "risk_range": return `(${rule.params.min_pct}% - ${rule.params.max_pct}%)`;
    case "min_planned_rr": return `(${rule.params.min_rr}R)`;
    case "high_risk_requires_rr": return `(${rule.params.risk_threshold_pct}% - ${rule.params.min_rr}%)`;
    case "risk_escalation_after_loss": return `(x${rule.params.escalation_factor})`;
    case "news_blackout": return `(${t("±{minutes} min", { minutes: String(rule.params.minutes) })})`;
    case "emotion_filter": return `(${((rule.params.states as string[]) ?? []).join(", ")})`;
    default: return "";
  }
}
function RuleCard({ finding, rule, custom, onOpen }: { finding: RuleFinding; rule?: RuleInstance; custom?: CustomRule; onOpen: () => void }) {
  const { t } = useI18n();
  const status = statusTone[finding.status];
  return <button type="button" onClick={onOpen} className={`w-full rounded-2xl border p-5 text-left transition hover:border-foreground/15 hover:bg-accent/40 ${status.card}`}>
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-lg font-semibold text-foreground">{t(finding.title)} {rule ? formatRuleParams(rule, t) : null}</h3>{custom ? <p className="mt-1 text-sm text-muted-foreground">{t("Broken when: {conditions}", { conditions: describeRule(custom, t) })}</p> : null}<p className="mt-1 text-sm text-muted-foreground">{t(CATEGORY[finding.category] ?? finding.category)}</p></div><div className="flex flex-wrap gap-2"><span className={`rounded-full border px-3 py-1 text-[11px] uppercase tracking-[0.14em] ${status.chip}`}>{t(status.label)}</span><span className={`rounded-full border px-3 py-1 text-[11px] uppercase tracking-[0.14em] ${impactTone[finding.impactStatus] ?? impactTone.unknown}`}>{finding.impactStatus === "positive" ? t("Positive impact") : finding.impactStatus === "negative" ? t("Negative impact") : finding.impactStatus === "neutral" ? t("Neutral impact") : t("No conclusion")}</span></div></div>
    <p className="mt-4 max-w-[90ch] text-sm leading-6 text-foreground/90">{finding.message}</p><div className="mt-4 flex flex-wrap gap-5 text-sm text-muted-foreground"><span>{t("Violations: {count}", { count: finding.violations })}</span><span>{t("Trades: {count}", { count: finding.affectedTrades })}</span><span className={metricTone(finding.impactR)}>{t("Impact: {value}", { value: formatR(finding.impactR) })}</span><span>{t("Confidence: {value}", { value: t(CONFIDENCE[finding.confidence] ?? finding.confidence) })}</span></div>
    <div className="mt-4 grid gap-3 md:grid-cols-2"><div className="rounded-xl border border-green/20 bg-green/10 p-4"><div className="text-[11px] uppercase tracking-[0.16em] text-green/80">{t("When followed ({count})", { count: finding.compliantCount })}</div><div className="mt-2 text-2xl font-semibold text-green">{formatR(finding.compliantAvgR)}</div></div><div className="rounded-xl border border-red/20 bg-red/10 p-4"><div className="text-[11px] uppercase tracking-[0.16em] text-red/80">{t("When broken ({count})", { count: finding.affectedTrades })}</div><div className="mt-2 text-2xl font-semibold text-red">{formatR(finding.violatedAvgR)}</div></div></div>
    {finding.recommendation ? <div className="mt-4 rounded-xl border border-border bg-muted/40 p-4 text-sm leading-6 text-foreground/90">{finding.recommendation}</div> : null}<div className="mt-4 text-sm font-medium text-primary">{t("Rule details →")}</div>
  </button>;
}
function useModalEscape(open: boolean, onClose: () => void) { useEffect(() => { if (!open) return; const handler = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); }; window.addEventListener("keydown", handler); return () => window.removeEventListener("keydown", handler); }, [open, onClose]); }
function CloseButton({ onClose }: { onClose: () => void }) { const { t } = useI18n(); return <Button variant="ghost" size="icon" type="button" onClick={onClose}  aria-label={t("Close")}><X className="h-5 w-5" /></Button>; }
function FindingModal({ finding, open, onClose }: { finding: RuleFinding | null; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { t, tn } = useI18n();
  useModalEscape(open, onClose);
  if (!open || !finding) return null;
  const metrics = [{ label: t("Violations"), value: String(finding.violations) }, { label: t("Impact"), value: formatR(finding.impactR), tone: metricTone(finding.impactR) }, { label: t("Followed"), value: formatR(finding.compliantAvgR), hint: tn(finding.compliantCount, "{count} trade", "{count} trades") }, { label: t("Broken"), value: formatR(finding.violatedAvgR), hint: tn(finding.affectedTrades, "{count} trade", "{count} trades") }];
  return <ModalPortal><div className={`${DIALOG_BACKDROP} fixed inset-0 z-50 flex items-center justify-center p-4`} onClick={onClose}><div className={dialogSurface("max-h-[90vh] w-full max-w-3xl overflow-y-auto p-6")} onClick={event => event.stopPropagation()}>
    <div className="mb-6 flex items-start justify-between gap-4"><div className="min-w-0"><h2 className="text-3xl font-semibold tracking-tight text-foreground">{t(finding.title)}</h2></div><CloseButton onClose={onClose} /></div>
    <div className={STRATEGY_SURFACE}><div className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{t("Conclusion")}</div><p className="mt-3 text-lg leading-7 text-foreground">{finding.message}</p><p className="mt-3 text-sm text-muted-foreground">{t("Status: {status} · Confidence: {confidence}", { status: t(statusTone[finding.status].label), confidence: t(CONFIDENCE[finding.confidence] ?? finding.confidence) })}</p></div>
    <div className="mt-5 grid gap-4 md:grid-cols-2">{metrics.map(metric => <div key={metric.label} className={STRATEGY_SURFACE}><div className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{metric.label}</div><div className={`mt-3 text-4xl font-semibold ${metric.tone ?? "text-foreground"}`}>{metric.value}</div>{metric.hint ? <div className="mt-1 text-sm text-muted-foreground">{metric.hint}</div> : null}</div>)}</div>
    <div className="mt-5 rounded-2xl border border-border bg-card p-5"><div className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{t("Evidence trades ({count})", { count: finding.evidenceTrades.length })}</div><div className="mt-4 space-y-3">{finding.evidenceTrades.length ? finding.evidenceTrades.map(trade => <button key={trade.id} type="button" onClick={() => router.push(`/journal?focusTradeIds=${encodeURIComponent(trade.id)}`)} className="flex w-full items-center justify-between rounded-xl border border-border bg-muted/40 px-4 py-3 text-left transition hover:border-foreground/15 hover:bg-accent/40" title={t("Open trade {id} in the journal", { id: shortId(trade.id) })}><div className="min-w-0"><div className="text-sm text-foreground/90">{trade.date} · {trade.pair} · {trade.session ?? "—"}</div><div className="mt-1 font-mono text-xs text-muted-foreground">ID: {shortId(trade.id)}</div></div><div className={`text-sm font-medium ${metricTone(trade.resultR)}`}>{formatR(trade.resultR)}</div></button>) : <p className="text-sm text-muted-foreground">{t("No specific violating trades found.")}</p>}</div><Button variant="secondary" size="md" type="button" onClick={() => router.push(`/journal?focusTradeIds=${encodeURIComponent(finding.evidenceTradeIds.join(","))}`)} >{t("Open all evidence trades in the journal")}</Button></div>
    <p className="mt-5 text-sm leading-6 text-muted-foreground">{t("Limitation: the comparison is descriptive and does not prove causation. Do not use it as an automatic signal to raise risk.")}</p>
  </div></div></ModalPortal>;
}
function StrategyDetailsModal({ strategy, open, onClose }: { strategy: StrategyProfile | null; open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  useModalEscape(open, onClose);
  if (!open || !strategy) return null;
  const activeRules = strategy.rules.filter(rule => rule.enabled);
  return <ModalPortal><div className={`${DIALOG_BACKDROP} fixed inset-0 z-50 flex items-center justify-center p-4`} onClick={onClose}><div className={dialogSurface("max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6")} onClick={event => event.stopPropagation()}>
    <div className="mb-6 flex items-start justify-between gap-4"><div className="min-w-0"><div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">{t("Strategy details")}</div><h2 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">{strategy.name}</h2><p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{strategy.description?.trim() || t("No description for this strategy yet.")}</p><div className="mt-4 flex flex-wrap gap-2"><span className="rounded-full border border-border bg-muted/40 px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-muted-foreground">{t("Active rules: {count}", { count: activeRules.length })}</span><span className="rounded-full border border-border bg-muted/40 px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-muted-foreground">{t("Created: {date}", { date: strategy.createdAt || "—" })}</span></div></div><CloseButton onClose={onClose} /></div>
    <div className="grid gap-4">{activeRules.length ? activeRules.map(rule => <div key={rule.ruleType} className={STRATEGY_SURFACE}><div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><div className="text-base font-semibold text-foreground">{t(ruleLibrary[rule.ruleType].title)} <span className="text-muted-foreground">{formatRuleParams(rule, t)}</span></div><div className="mt-1 text-sm text-muted-foreground">{t(ruleLibrary[rule.ruleType].description)}</div></div><span className="rounded-full border border-green/20 bg-green/10 px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-green">{t("Active rule")}</span></div><div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{Object.entries(rule.params).map(([key, value]) => <div key={`${rule.ruleType}-${key}`} className="rounded-xl border border-border bg-muted/40 p-4"><div className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">{key}</div><div className="mt-2 text-sm font-medium text-foreground">{Array.isArray(value) ? value.join(", ") : String(value)}</div></div>)}</div></div>) : <div className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">{t("This strategy has no active rules yet.")}</div>}
      {(strategy.customRules ?? []).filter(rule => rule.enabled).map(rule => <div key={rule.id} className={STRATEGY_SURFACE}><div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><div className="text-base font-semibold text-foreground">{rule.name}</div><div className="mt-1 text-sm text-muted-foreground">{t("Broken when: {conditions}", { conditions: describeRule(rule, t) })}</div></div><span className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] text-primary">{t("Own rule")}</span></div></div>)}</div>
  </div></div></ModalPortal>;
}
export function StrategyControlTab() {
  const { trades: allTrades, visibleTrades, loading: tradesLoading, error: tradesError, activeAccountId } = useTrades();
  const { strategies, activeStrategy, setSelectedStrategyId, loading: strategiesLoading, saving, error: strategiesError, canCreate, createStrategy, updateStrategy, duplicateStrategy, requestDelete, confirmation, reload } = useStrategies();
  const loading = tradesLoading || strategiesLoading;
  const error = tradesError || strategiesError;
  const [selectedFinding, setSelectedFinding] = useState<RuleFinding | null>(null);
  const [strategyDetailsOpen, setStrategyDetailsOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  /** The strategy being edited; null while creating a new one. */
  const [editing, setEditing] = useState<StrategyProfile | null>(null);
  const { timezone } = useTimezone();
  const { t, tn } = useI18n();
  const [period, setPeriod] = useState(() => defaultZonedPeriod(3, new Date(), timezone));
  const accountRef = useRef(activeAccountId);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- resets local form/selection state when its input changes
  useEffect(() => { accountRef.current = activeAccountId; setSelectedFinding(null); setStrategyDetailsOpen(false); setBuilderOpen(false); setEditing(null); }, [activeAccountId]);
  const filteredTrades = useMemo(() => visibleTrades.filter(trade => isInZonedPeriod(trade.opened_at, period, timezone)), [visibleTrades, period, timezone]);
  // Refetch news links when the set of trades or their entry times change.
  const newsKey = useMemo(() => tradeNewsKey(allTrades), [allTrades]);
  const { byTrade: tradeNews } = useTradeNews(newsKey);
  const playbook = usePlaybook();
  const strategyTrades = useMemo(() => withSystemFacts(filteredTrades.map(trade => {
    const base = toStrategyControlTrade(trade, timezone);
    const news = tradeNews?.get(trade.id);
    return news ? { ...base, nearestHighNewsMinutes: news.nearestHighMinutes } : base;
  }), playbook.assessed), [filteredTrades, timezone, tradeNews, playbook.assessed]);
  const breakevenR = useBreakevenR();
  const analysis = useMemo(() => activeStrategy ? analyzeTrades(strategyTrades, activeStrategy, period, t, breakevenR) : null, [activeStrategy, strategyTrades, period, t, breakevenR]);
  const sortedFindings = useMemo(() => { if (!analysis) return []; const rank = { critical: 0, warning: 1, insufficient: 2, no_data: 3, ok: 4 }; return [...analysis.findings].sort((a, b) => rank[a.status] - rank[b.status]); }, [analysis]);
  const cost = useMemo(() => activeStrategy ? violationCost(strategyTrades, activeStrategy.rules, (ruleType, trades, params) => ruleEvaluators[ruleType]({ trades, params, breakevenR }).evidenceTrades, breakevenR, activeStrategy.customRules) : null, [activeStrategy, strategyTrades, breakevenR]);
  const focusFindings = useMemo(() => sortedFindings.filter(finding => finding.status !== "ok"), [sortedFindings]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const id = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(id); }, []);
  const [chosen, setChosen] = useState<Section | null>(null);
  // `?section=plans` (`/playbook`, the "p" shortcut, old links) opens the rules with the plans in view.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("section");
    const section = requested === "plans" ? "rules" : requested;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the address once after hydration
    if (isSection(section)) setChosen(section);
    if (requested === "plans") window.setTimeout(() => document.getElementById("trade-plans")?.scrollIntoView({ block: "start" }), 0);
  }, []);
  const [planOpen, setPlanOpen] = useState(false);
  /** A new user starts with the rules; once there is a strategy and trades, with the analysis (owner decision 2026-12-06). */
  const section: Section = chosen ?? (activeStrategy && visibleTrades.length ? "analysis" : "rules");
  const accountState = useMemo(() => activeAccountId === "all" ? null : playbook.accountState(activeAccountId, now), [activeAccountId, now, playbook]);
  const tradingWindow = useMemo(() => windowAt(now, playbook.config), [now, playbook.config]);
  const accountPlans = activeAccountId === "all" ? playbook.plans : playbook.plans.filter(plan => plan.account_id === activeAccountId);
  const marks = useMemo(() => analysis ? assessmentsFromAnalysis(analysis, playbook.assessed) : playbook.assessed, [analysis, playbook.assessed]);
  function refreshAll() { void reload(); void playbook.reloadSystems(); }
  async function saveSystem(next: Parameters<typeof playbook.saveConfig>[0]) { await playbook.saveConfig(next); void reload(); }
  async function handleCreateStrategy(strategy: StrategyProfile) { const accountId = activeAccountId; try { if (editing) await updateStrategy(editing.id, strategy); else await createStrategy(strategy); void playbook.reloadSystems(); if (accountRef.current === accountId) { setBuilderOpen(false); setEditing(null); } } catch { /* Keep the builder open; the hook exposes the save error. */ } }
  function openEditor(strategy: StrategyProfile | null) { setEditing(strategy); setBuilderOpen(true); }
  function handleDeleteStrategy() { if (!activeStrategy || saving) return; setStrategyDetailsOpen(false); setSelectedFinding(null); requestDelete(activeStrategy); }
  async function handleDuplicateStrategy() { if (!activeStrategy || !canCreate || saving) return; try { await duplicateStrategy(activeStrategy); } catch { /* The hook exposes the save error. */ } }
  if (builderOpen) return <div className="w-full min-w-0 space-y-6"><div><div className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{t("Trade Vault · strategy builder")}</div><h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{editing ? t("Edit strategy") : t("New strategy")}</h1><p className="mt-2 text-sm text-muted-foreground">{editing ? t("Changes apply to this strategy only; trades are not changed.") : t("Creating a new strategy does not affect existing ones.")}</p></div>{strategiesError ? <div role="alert" className="rounded-xl border border-red/20 bg-red/10 p-4 text-sm text-red">{t(strategiesError)}</div> : null}<fieldset disabled={saving} aria-busy={saving} className="min-w-0 border-0 p-0"><StrategyBuilder key={editing?.id ?? "new"} initial={editing ?? undefined} onSave={handleCreateStrategy} onCancel={() => { setBuilderOpen(false); setEditing(null); }} /></fieldset>{saving ? <p role="status" className="text-sm text-muted-foreground">{t("Saving the strategy…")}</p> : null}</div>;
  const sections: { value: Section; label: string }[] = [{ value: "rules", label: t("Rules and plans") }, { value: "analysis", label: t("Analysis") }];
  return <>
    {confirmation}
    <div className="w-full min-w-0 space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"><div className="min-w-0"><h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{t("Trading system")}</h1><p className="mt-2 max-w-3xl text-sm text-muted-foreground">{t("Your rules in one place, plans before the entry, and how closely trades follow the rules.")}</p></div><Segmented aria-label={t("Trading system section")} value={section} onChange={setChosen} options={sections} /></div>
      {section === "rules" && <>
        <PlaybookMigrationCard onMoved={refreshAll} />
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 2xl:flex-row 2xl:items-center 2xl:justify-between"><div className="flex flex-1 flex-col gap-4 2xl:flex-row 2xl:items-center"><div className="flex min-w-0 items-center gap-3 sm:min-w-[260px]"><span className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{t("Strategy")}</span><Select aria-label={t("Strategy")} value={activeStrategy?.id ?? ""} onChange={event => setSelectedStrategyId(event.target.value)} className="min-w-0 flex-1 sm:min-w-[240px]">{strategies.length === 0 ? <option value="">{t("No strategies")}</option> : strategies.map(strategy => <option key={strategy.id} value={strategy.id}>{strategy.name}</option>)}</Select></div><div className="flex min-w-0 items-center gap-3"><div className="truncate text-sm text-muted-foreground">{activeStrategy?.description || t("Short description of the active strategy")}</div>{activeStrategy ? <Button variant="secondary" size="sm" type="button" onClick={() => setStrategyDetailsOpen(true)} >{t("View details")}</Button> : null}</div></div><div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"><Button variant="primary" size="md" type="button" className="col-span-2" onClick={() => openEditor(null)} disabled={!canCreate || saving || loading} >{t("+ Create strategy")}</Button><Button variant="secondary" size="md" type="button" className="whitespace-nowrap px-2 sm:px-4" onClick={() => activeStrategy && openEditor(activeStrategy)} disabled={!activeStrategy || saving || loading} >{t("Edit")}</Button><Button variant="secondary" size="md" type="button" className="whitespace-nowrap px-2 sm:px-4" onClick={() => void handleDuplicateStrategy()} disabled={!canCreate || !activeStrategy || saving || loading} >{t("Duplicate as new")}</Button><Button variant="destructive" size="md" type="button" onClick={handleDeleteStrategy} disabled={!activeStrategy || saving || loading} >{t("Delete")}</Button></div></div>
      {!canCreate ? <p role="status" className="text-sm text-muted-foreground">{t("Pick a specific account in the switcher above to create a strategy.")}</p> : null}
        {playbook.plansAvailable === false && <p role="status" className="m-0 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm">{t("Trade plans are not stored yet: the database migration for them waits for approval. The rules, the state and the automatic marks already work.")}</p>}
        <div id="trade-plans" className="grid scroll-mt-24 gap-10 rounded-2xl border border-border bg-card p-4 lg:grid-cols-2">
          <PlaybookStatus state={accountState} window={tradingWindow} config={playbook.config} compact onNewPlan={playbook.plansAvailable === false ? undefined : () => setPlanOpen(true)} />
          <section aria-label={t("Trade plans")} className="space-y-4"><h2 className="m-0 text-base font-semibold">{t("Trade plans")}</h2>
            {playbook.plansError && <p role="alert" className="m-0 text-sm text-red">{t(playbook.plansError)}</p>}
            <PlansList plans={accountPlans} match={playbook.match} onPatch={playbook.patchPlan} onDelete={playbook.deletePlan} />
          </section>
        </div>
        {activeAccountId === "all" ? <p role="status" className="text-sm text-muted-foreground">{t("Pick an account to edit its trading windows, risk ladder and plan settings.")}</p> : <section aria-label={t("Trading-system settings")} className="space-y-3"><div><h2 className="m-0 text-base font-semibold">{t("Trading-system settings")}</h2><p className="m-0 mt-1 text-sm text-muted-foreground">{playbook.systemStrategy ? t("Saved in strategy “{name}”: windows, limits, risk ladder and plan checks.", { name: playbook.systemStrategy.name }) : t("This account has no strategy yet: the settings are saved as your general Playbook until you create one.")}</p></div><PlaybookRules config={playbook.config} onSave={saveSystem} /></section>}
      </>}
      {section === "analysis" && <>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div className="flex min-w-0 items-center gap-3"><span className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{t("Strategy")}</span><Select aria-label={t("Strategy")} value={activeStrategy?.id ?? ""} onChange={event => setSelectedStrategyId(event.target.value)} className="min-w-0 flex-1 sm:min-w-[240px]">{strategies.length === 0 ? <option value="">{t("No strategies")}</option> : strategies.map(strategy => <option key={strategy.id} value={strategy.id}>{strategy.name}</option>)}</Select></div><div className="grid grid-cols-2 gap-3">{(["start", "end"] as const).map(key => <label key={key} className="min-w-0 rounded-2xl border border-border bg-card px-3 py-3 sm:px-4"><div className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{key === "start" ? t("From") : t("To")}</div><DateTimeField type="date" value={period[key]} aria-label={key === "start" ? t("From") : t("To")} onChange={day => setPeriod(current => ({ ...current, [key]: day }))} className="mt-2" /></label>)}</div></div>
      {loading ? <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">{t("Loading trades and strategies…")}</div> : error ? <div role="alert" className="rounded-2xl border border-red/20 bg-red/10 p-6 text-sm text-red">{t("Could not load data: {error}", { error: t(error) })}</div> : !activeStrategy || !analysis ? <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">{t("This account has no saved strategies yet. Create the first one in Rules.")}</div> : <>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5"><StatCard label={t("Rule compliance")} value={formatPct(analysis.compliance)} hint={analysis.compliance === null ? t("No trade has the data the rules need") : tn(analysis.checkedTrades, "{clean} of {count} checked trade", "{clean} of {count} checked trades", { clean: analysis.cleanTrades })} icon={<ShieldCheck className="h-5 w-5" />} /><StatCard label={t("Discipline risk")} value={`${analysis.disciplineRisk}/100`} hint={analysis.disciplineRisk >= 70 ? t("High") : analysis.disciplineRisk >= 40 ? t("Medium") : t("Low")} icon={<AlertTriangle className="h-5 w-5" />} /><StatCard label={t("Winrate")} value={analysis.winRate !== null ? `${analysis.winRate}%` : "—"} hint={t("Descriptive metric for the period")} icon={<TrendingUp className="h-5 w-5" />} /><StatCard label={t("Result")} value={formatR(analysis.totalR)} hint={analysis.averageR !== null ? t("avg {value} / trade", { value: `${analysis.averageR >= 0 ? "+" : ""}${analysis.averageR}R` }) : t("Not enough data")} icon={<Target className="h-5 w-5" />} valueTone={metricTone(analysis.totalR)} /><StatCard label={t("Average risk")} value={analysis.averageRisk !== null ? `${analysis.averageRisk.toFixed(1)}%` : "—"} hint={t("Per trade")} icon={<Scale className="h-5 w-5" />} /></div>
        <ViolationCostPanel trades={strategyTrades} strategy={activeStrategy} />
        <div className="grid gap-6 lg:grid-cols-2"><DisciplineMetrics trades={visibleTrades} assessed={marks} config={playbook.config} now={now} /><section aria-label={t("Trades and discipline")} className="space-y-3"><h2 className="m-0 text-base font-semibold">{t("Trades and discipline")}</h2><TradeDisciplineList trades={filteredTrades} assessed={marks} /></section></div>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1.12fr)_380px]"><div className="min-w-0 space-y-4"><div className={STRATEGY_SURFACE}><div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><div className="text-lg font-semibold text-foreground">{t("Strategy rules: {name}", { name: analysis.strategyName })}</div><div className="mt-1 text-sm text-muted-foreground">{t("Facts, violations and their results")}</div></div><div className="text-sm text-muted-foreground">{tn(focusFindings.length, "{count} needs attention", "{count} need attention")}</div></div></div>{sortedFindings.map(finding => <RuleCard key={finding.key} finding={finding} rule={activeStrategy.rules.find(rule => rule.ruleType === finding.ruleType)} custom={activeStrategy.customRules?.find(rule => `custom:${rule.id}` === finding.key)} onOpen={() => setSelectedFinding(finding)} />)}</div>
          <div className="min-w-0 space-y-4 xl:sticky xl:top-6 xl:self-start"><div className={STRATEGY_SURFACE}><div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">{t("RR / P&L summary")}</div><div className="mt-4 grid gap-3"><div className="grid grid-cols-2 gap-3"><SummaryMetric label={t("Average RR")} value={analysis.averagePlannedRR !== null ? `${analysis.averagePlannedRR}R` : "—"} hint={t("Available trades")} /><SummaryMetric label={t("Median RR")} value={analysis.medianPlannedRR !== null ? `${analysis.medianPlannedRR}R` : "—"} hint={t("Planned")} /></div><div className="grid grid-cols-2 gap-3"><SummaryMetric label={t("Without violations")} value={cost ? formatR(cost.cleanR) : "—"} hint={tn(cost ? cost.points.length - cost.violatingTrades : 0, "{count} trade", "{count} trades")} tone={metricTone(cost?.cleanR)} /><SummaryMetric label={t("With violations")} value={cost ? formatR(cost.actualR - cost.cleanR) : "—"} hint={tn(cost?.violatingTrades ?? 0, "{count} trade", "{count} trades")} tone={metricTone(cost ? cost.actualR - cost.cleanR : null)} /></div></div><p className="mt-4 text-sm leading-6 text-muted-foreground">{t("The comparison is descriptive: it shows a link in this period but does not prove causation.")}</p></div><div className={STRATEGY_SURFACE}><div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">{t("Current focus")}</div><div className="mt-3 text-2xl font-semibold text-foreground">{t("Room to improve")}</div><div className="mt-4 space-y-3">{analysis.recommendations.length ? analysis.recommendations.slice(0, 4).map((recommendation, index) => <div key={`${index}-${recommendation}`} className="rounded-xl border border-border bg-muted/40 p-4 text-sm leading-6 text-foreground/90">{recommendation}</div>) : <div className="rounded-xl border border-green/20 bg-green/10 p-4 text-sm text-green">{t("No critical violation patterns in the selected period.")}</div>}</div></div><div className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">{t("Period: {start} — {end} · Trades in the journal: {count}", { start: dateLabel(period.start), end: dateLabel(period.end), count: filteredTrades.length })}</div></div>
        </div>
      </>}
      </>}
    </div>
    <PlanForm open={planOpen} accountId={activeAccountId === "all" ? null : activeAccountId} config={playbook.config} stateFor={playbook.accountState} onSave={playbook.createPlan} onClose={() => setPlanOpen(false)} />
    <StrategyDetailsModal strategy={activeStrategy} open={strategyDetailsOpen} onClose={() => setStrategyDetailsOpen(false)} />
    <FindingModal finding={selectedFinding} open={!!selectedFinding} onClose={() => setSelectedFinding(null)} />
  </>;
}
