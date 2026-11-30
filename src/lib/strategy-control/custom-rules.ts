/**
 * Own rules of a strategy (ADR 0028): the trader composes "forbidden when …" from conditions on facts the site
 * computes for every trade by itself — the time and day of the entry, what had already happened that day, what
 * else was open, how long the trade was held. Nothing has to be ticked on each trade.
 */
import { msg } from "../i18n/core";
import { DEFAULT_BREAKEVEN_R } from "../journal/trade-outcome";
import type { Trade } from "./types";

export type FactKind = "number" | "choice" | "text" | "yesno";
export type FactKey =
  | "weekday" | "hour" | "session" | "pair" | "direction"
  | "entryOfDay" | "lossesBefore" | "minutesSinceLoss" | "dayResultR"
  | "openAtEntry" | "sameCurrencyOpen" | "holdMinutes"
  | "riskPct" | "plannedRR" | "newsMinutes" | "withTrend"
  | "setup" | "emotion";

export type FactDefinition = { key: FactKey; label: string; kind: FactKind; unit?: string; options?: string[]; hint?: string };

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Every fact a condition can use. Labels are English sources for t(). */
export const FACTS: readonly FactDefinition[] = [
  { key: "weekday", label: msg("Day of the week"), kind: "choice", options: [...WEEKDAYS] },
  { key: "hour", label: msg("Entry time (your clock)"), kind: "number", unit: "h", hint: msg("14.5 = 14:30") },
  { key: "session", label: msg("Session"), kind: "choice", options: ["Asia", "London", "NY", "Other"] },
  { key: "pair", label: msg("Instrument"), kind: "text", hint: msg("EUR/USD, XAU/USD, US30…") },
  { key: "direction", label: msg("Direction"), kind: "choice", options: ["Long", "Short"] },
  { key: "entryOfDay", label: msg("Entry number of the day"), kind: "number", hint: msg("1 = the first entry of the day") },
  { key: "lossesBefore", label: msg("Losses already closed that day"), kind: "number" },
  { key: "minutesSinceLoss", label: msg("Minutes since the last closed loss"), kind: "number", unit: "min", hint: msg("Only entries after a loss that day are checked") },
  { key: "dayResultR", label: msg("Day result before the entry"), kind: "number", unit: "R" },
  { key: "openAtEntry", label: msg("Other trades open at the entry"), kind: "number" },
  { key: "sameCurrencyOpen", label: msg("Open trades in the same currency"), kind: "number", hint: msg("EUR/USD and GBP/USD share USD") },
  { key: "holdMinutes", label: msg("Time in the trade"), kind: "number", unit: "min" },
  { key: "riskPct", label: msg("Risk"), kind: "number", unit: "%" },
  { key: "plannedRR", label: msg("Planned R:R"), kind: "number", hint: msg("From the initial stop") },
  { key: "newsMinutes", label: msg("Minutes to the nearest red news"), kind: "number", unit: "min" },
  { key: "withTrend", label: msg("With the higher-timeframe bias"), kind: "yesno" },
  { key: "setup", label: msg("Setup"), kind: "text" },
  { key: "emotion", label: msg("Emotion"), kind: "text" },
];
const FACT = new Map(FACTS.map(fact => [fact.key, fact]));

export type Operator = "lt" | "lte" | "gt" | "gte" | "eq" | "in" | "not_in" | "is";
export const OPERATORS: Record<FactKind, Operator[]> = { number: ["lt", "lte", "gt", "gte", "eq"], choice: ["in", "not_in"], text: ["in", "not_in"], yesno: ["is"] };
export type Condition = { fact: FactKey; op: Operator; value: number | string[] | boolean };
/** A trade breaks the rule when ALL its conditions hold. */
export type CustomRule = { id: string; name: string; enabled: boolean; conditions: Condition[] };

export type Facts = Partial<Record<FactKey, number | string | boolean | null>>;

const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000;
const isLoss = (trade: Trade, breakevenR: number) => typeof trade.resultR === "number" && trade.resultR <= -breakevenR;
const currencies = (pair: string) => {
  const [base, quote] = pair.toUpperCase().split("/");
  return quote ? [base, quote] : [];
};
const weekdayOf = (date: string) => WEEKDAYS[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7];

/**
 * The facts of every trade, from the trades themselves. "Before the entry" always means closed before the
 * moment the trade was opened, on the trade's opening day (the user's zone), as in ADR 0024.
 */
export function tradeFacts(trades: readonly Trade[], breakevenR = DEFAULT_BREAKEVEN_R): Map<string, Facts> {
  const byOpen = [...trades].filter(trade => trade.openedAt).sort((a, b) => (a.openedAt as string).localeCompare(b.openedAt as string) || a.id.localeCompare(b.id));
  const facts = new Map<string, Facts>();
  for (const trade of trades) {
    const openedAt = trade.openedAt ?? null;
    const sameDay = openedAt ? byOpen.filter(other => other.date === trade.date) : [];
    const closedBefore = openedAt ? trades.filter(other => other.id !== trade.id && other.closedDate === trade.date && other.closedAt && other.closedAt <= openedAt) : [];
    const losses = closedBefore.filter(other => isLoss(other, breakevenR));
    const lastLoss = losses.map(other => other.closedAt as string).sort().pop();
    const open = openedAt ? trades.filter(other => other.id !== trade.id && other.openedAt && other.openedAt <= openedAt && (!other.closedAt || other.closedAt > openedAt)) : [];
    const mine = currencies(trade.pair);
    const resultKnown = closedBefore.every(other => typeof other.resultR === "number");
    facts.set(trade.id, {
      weekday: trade.date ? weekdayOf(trade.date) : null,
      hour: typeof trade.openHour === "number" ? trade.openHour : null,
      session: trade.session ?? null,
      pair: trade.pair || null,
      direction: trade.direction,
      entryOfDay: openedAt ? sameDay.findIndex(other => other.id === trade.id) + 1 : null,
      lossesBefore: openedAt ? losses.length : null,
      // Only an entry made after a loss that day has this fact; others are not checked by such a condition.
      minutesSinceLoss: openedAt && lastLoss ? Math.round(minutes(lastLoss, openedAt)) : null,
      dayResultR: openedAt && resultKnown ? Math.round(closedBefore.reduce((sum, other) => sum + (other.resultR as number), 0) * 100) / 100 : null,
      openAtEntry: openedAt ? open.length : null,
      sameCurrencyOpen: openedAt && mine.length ? open.filter(other => currencies(other.pair).some(code => mine.includes(code))).length : null,
      holdMinutes: openedAt && trade.closedAt ? Math.round(minutes(openedAt, trade.closedAt)) : null,
      riskPct: typeof trade.riskPct === "number" ? Math.round(trade.riskPct * 100) / 100 : null,
      plannedRR: typeof trade.plannedRR === "number" ? trade.plannedRR : null,
      newsMinutes: typeof trade.nearestHighNewsMinutes === "number" ? Math.abs(trade.nearestHighNewsMinutes) : null,
      withTrend: trade.htfBias ? (trade.htfBias === "Bullish") === (trade.direction === "Long") : null,
      setup: trade.setup?.trim() || null,
      emotion: trade.emotion ?? null,
    });
  }
  return facts;
}

const norm = (value: string) => value.trim().toLowerCase().replace(/[\s/._-]/g, "");

/** true / false when the trade has the fact, null when it does not (the condition cannot be checked). */
export function conditionHolds(condition: Condition, facts: Facts): boolean | null {
  const value = facts[condition.fact];
  if (value === null || value === undefined) return null;
  const target = condition.value;
  switch (condition.op) {
    case "lt": return typeof value === "number" && typeof target === "number" ? value < target : null;
    case "lte": return typeof value === "number" && typeof target === "number" ? value <= target : null;
    case "gt": return typeof value === "number" && typeof target === "number" ? value > target : null;
    case "gte": return typeof value === "number" && typeof target === "number" ? value >= target : null;
    case "eq": return typeof value === "number" && typeof target === "number" ? Math.abs(value - target) < 1e-9 : null;
    case "in": case "not_in": {
      if (!Array.isArray(target) || typeof value !== "string") return null;
      const found = target.some(item => norm(item) === norm(value));
      return condition.op === "in" ? found : !found;
    }
    case "is": return typeof value === "boolean" && typeof target === "boolean" ? value === target : null;
  }
}

/** Trades the rule could check (every fact known) and those that broke it (every condition held). */
export function evaluateCustom(rule: CustomRule, trades: readonly Trade[], facts: Map<string, Facts>) {
  const checked: Trade[] = [], broken: Trade[] = [];
  for (const trade of trades) {
    const results = rule.conditions.map(condition => conditionHolds(condition, facts.get(trade.id) ?? {}));
    if (!results.length || results.some(result => result === null)) continue;
    checked.push(trade);
    if (results.every(Boolean)) broken.push(trade);
  }
  return { checked, broken };
}

/* ---------- Ready-made examples the builder offers ---------- */
export const CUSTOM_PRESETS: readonly { name: string; conditions: Condition[] }[] = [
  { name: msg("Pause after a stop"), conditions: [{ fact: "minutesSinceLoss", op: "lt", value: 30 }] },
  { name: msg("One position at a time"), conditions: [{ fact: "openAtEntry", op: "gte", value: 1 }] },
  { name: msg("No two trades on one currency"), conditions: [{ fact: "sameCurrencyOpen", op: "gte", value: 1 }] },
  { name: msg("No Friday afternoons"), conditions: [{ fact: "weekday", op: "in", value: ["Fri"] }, { fact: "hour", op: "gte", value: 15 }] },
  { name: msg("Stop the day after −2R"), conditions: [{ fact: "dayResultR", op: "lte", value: -2 }] },
  { name: msg("Only with the trend"), conditions: [{ fact: "withTrend", op: "is", value: false }] },
  { name: msg("No panic closes"), conditions: [{ fact: "holdMinutes", op: "lt", value: 5 }] },
];

/* ---------- Storage ---------- */
export const MAX_CUSTOM_RULES = 20;
const ID = /^[a-z0-9-]{4,40}$/i;
export class CustomRuleError extends Error {}

/** Validates rules from the client or the database; throws CustomRuleError on anything unexpected. */
export function parseCustomRules(value: unknown): CustomRule[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_CUSTOM_RULES) throw new CustomRuleError("Invalid own rules");
  const ids = new Set<string>();
  return value.map(item => {
    if (!item || typeof item !== "object") throw new CustomRuleError("Invalid own rule");
    const { id, name, enabled, conditions } = item as Record<string, unknown>;
    if (typeof id !== "string" || !ID.test(id) || ids.has(id)) throw new CustomRuleError("Invalid own rule id");
    ids.add(id);
    if (typeof name !== "string" || !name.trim() || name.length > 80) throw new CustomRuleError("Invalid own rule name");
    if (typeof enabled !== "boolean" || !Array.isArray(conditions) || !conditions.length || conditions.length > 5) throw new CustomRuleError("Invalid own rule conditions");
    return {
      id, name: name.trim(), enabled,
      conditions: conditions.map(raw => {
        const { fact, op, value: target } = (raw ?? {}) as Record<string, unknown>;
        const definition = FACT.get(fact as FactKey);
        if (!definition || !OPERATORS[definition.kind].includes(op as Operator)) throw new CustomRuleError("Invalid own rule condition");
        if (definition.kind === "number" && (typeof target !== "number" || !Number.isFinite(target) || Math.abs(target) > 100_000)) throw new CustomRuleError("Invalid own rule value");
        if (definition.kind === "yesno" && typeof target !== "boolean") throw new CustomRuleError("Invalid own rule value");
        if ((definition.kind === "choice" || definition.kind === "text")) {
          if (!Array.isArray(target) || !target.length || target.length > 50 || target.some(entry => typeof entry !== "string" || !entry.trim() || entry.length > 60)) throw new CustomRuleError("Invalid own rule value");
          if (definition.kind === "choice" && target.some(entry => !definition.options?.includes(entry as string))) throw new CustomRuleError("Invalid own rule value");
        }
        return { fact: fact as FactKey, op: op as Operator, value: Array.isArray(target) ? [...new Set((target as string[]).map(entry => entry.trim()))] : target as number | boolean };
      }),
    };
  });
}

export function factDefinition(key: FactKey): FactDefinition {
  return FACT.get(key) as FactDefinition;
}
