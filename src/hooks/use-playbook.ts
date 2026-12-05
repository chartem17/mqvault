"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTrades } from "@/hooks/use-trades";
import { usePreferences } from "@/components/providers/preferences-provider";
import { DEFAULT_PLAYBOOK, sanitizePlaybook, type PlaybookConfig } from "@/lib/playbook/config";
import { dayStatus, riskState, windowAt } from "@/lib/playbook/engine";
import { matchPlans, pendingPlansToday, type PlanDraft, type TradePlan } from "@/lib/playbook/plans";
import { assessTrades, type TradeAssessment } from "@/lib/playbook/discipline";
import { isRecord, toStrategyProfile, type StoredStrategy } from "@/lib/strategy-control/strategy-storage";
import { systemPatch, systemsByAccount, tradingSystemConfig } from "@/lib/strategy-control/trading-system";
import type { StrategyProfile } from "@/lib/strategy-control/types";
import { zonedParts } from "@/lib/time/timezone";

type PlansState = { plans: TradePlan[]; available: boolean | null; error: string | null };
export class PlanRejected extends Error { constructor(message: string, readonly failed: string[]) { super(message); } }

async function call<T>(method: string, body?: unknown): Promise<T> {
  const response = await fetch("/api/trade-plans", { method, cache: "no-store", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 422) throw new PlanRejected(payload.error ?? "The checklist is not passed", Array.isArray(payload.failed) ? payload.failed : []);
  if (!response.ok) throw new Error(payload.error ?? `Request failed (${response.status})`);
  return payload as T;
}

type AccountSystem = StrategyProfile & { accountId: string; definition: Record<string, unknown> };

/** Every strategy of the user, newest first, keeping the stored definition so a save does not drop its other parts. */
async function loadSystems(): Promise<AccountSystem[]> {
  const response = await fetch("/api/strategies?accountId=all", { cache: "no-store", credentials: "same-origin" });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(payload) || !Array.isArray(payload.strategies)) throw new Error("Could not load strategies");
  return (payload.strategies as StoredStrategy[]).flatMap(row => {
    try { return [{ ...toStrategyProfile(row), accountId: row.account_id, definition: isRecord(row.definition) ? row.definition : {} }]; } catch { return []; }
  });
}

/**
 * Trading-system data for the UI (ADR 0033): each account's rules come from its newest strategy, the old
 * `preferences.playbook` fills what a strategy does not set; then trade plans, plan ↔ trade matches and the
 * discipline assessment of every trade, each account on its own rules.
 */
export function usePlaybook() {
  const { preferences, update } = usePreferences();
  const { trades, activeAccountId } = useTrades();
  const legacy = useMemo<PlaybookConfig>(() => preferences.playbook ? sanitizePlaybook(preferences.playbook) : DEFAULT_PLAYBOOK, [preferences.playbook]);
  const [systemList, setSystemList] = useState<AccountSystem[]>([]);
  const reloadSystems = useCallback(async () => { try { setSystemList(await loadSystems()); } catch { /* Keep the last known rules. */ } }, []);
  useEffect(() => { const timer = window.setTimeout(() => void reloadSystems(), 0); return () => window.clearTimeout(timer); }, [reloadSystems]);
  const systems = useMemo(() => systemsByAccount(systemList), [systemList]);
  const configFor = useCallback((accountId: string | null) => tradingSystemConfig(accountId ? systems.get(accountId) ?? null : null, legacy), [systems, legacy]);
  /** The rules of the account picked in the switcher; "all accounts" shows the old Playbook. */
  const config = useMemo(() => configFor(activeAccountId === "all" ? null : activeAccountId), [configFor, activeAccountId]);
  const [state, setState] = useState<PlansState>({ plans: [], available: null, error: null });

  const load = useCallback(async () => {
    try {
      const data = await call<{ plans: TradePlan[]; available: boolean }>("GET");
      setState({ plans: data.plans ?? [], available: data.available !== false, error: null });
    } catch (error) { setState(current => ({ ...current, error: error instanceof Error ? error.message : "Failed to load plans" })); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Each account is matched and assessed on its own rules; the results are merged.
  const { match, assessed } = useMemo(() => {
    const accounts = [...new Set(trades.map(trade => trade.account_id))];
    const byTrade = new Map<string, string>(), byPlan = new Map<string, string>();
    const marks = new Map<string, TradeAssessment>();
    for (const accountId of accounts) {
      const own = trades.filter(trade => trade.account_id === accountId), plans = state.plans.filter(plan => plan.account_id === accountId);
      const accountConfig = configFor(accountId);
      const accountMatch = matchPlans(plans, own, accountConfig);
      accountMatch.byTrade.forEach((plan, trade) => byTrade.set(trade, plan));
      accountMatch.byPlan.forEach((trade, plan) => byPlan.set(plan, trade));
      assessTrades(own, plans, accountMatch, accountConfig).forEach((mark, id) => marks.set(id, mark));
    }
    return { match: { byTrade, byPlan }, assessed: marks };
  }, [trades, state.plans, configFor]);

  /** Window, daily limits and risk of one account right now. */
  const accountState = useCallback((accountId: string, now: Date) => {
    const at = now.getTime();
    const config = configFor(accountId);
    const own = trades.filter(trade => trade.account_id === accountId);
    const today = zonedParts(at, config.timezone).date;
    const pending = pendingPlansToday(state.plans, match, accountId, today, iso => zonedParts(iso, config.timezone).date);
    return { window: windowAt(at, config), day: dayStatus(own, pending, at, config), risk: riskState(own, config, at) };
  }, [trades, state.plans, match, configFor]);

  const createPlan = useCallback(async (draft: PlanDraft) => {
    const data = await call<{ plan: TradePlan }>("POST", draft);
    setState(current => ({ ...current, plans: [data.plan, ...current.plans] }));
    return data.plan;
  }, []);
  const patchPlan = useCallback(async (body: { id: string; status?: "cancelled"; trade_id?: string | null }) => {
    const data = await call<{ plan: TradePlan }>("PATCH", body);
    setState(current => ({ ...current, plans: current.plans.map(plan => plan.id === data.plan.id ? data.plan : plan) }));
  }, []);
  const deletePlan = useCallback(async (id: string) => {
    await call("DELETE", { id });
    setState(current => ({ ...current, plans: current.plans.filter(plan => plan.id !== id) }));
  }, []);
  /** Saves into the active account's strategy when it has one (rules + system); otherwise into the old Playbook. */
  const saveConfig = useCallback(async (next: PlaybookConfig | null) => {
    const strategy = activeAccountId === "all" ? null : systems.get(activeAccountId) ?? null;
    if (!strategy || !next) return update({ playbook: next });
    const { rules, system } = systemPatch(strategy, next);
    const response = await fetch("/api/strategies", { method: "PATCH", cache: "no-store", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: strategy.id, definition: { ...strategy.definition, rules, system } }) });
    if (!response.ok) throw new Error("Could not save the trading system");
    await reloadSystems();
  }, [activeAccountId, systems, update, reloadSystems]);
  const systemStrategy = activeAccountId === "all" ? null : systems.get(activeAccountId) ?? null;

  return { config, configFor, saveConfig, systemStrategy, reloadSystems, plans: state.plans, plansAvailable: state.available, plansError: state.error, reloadPlans: load, match, assessed, accountState, createPlan, patchPlan, deletePlan };
}
