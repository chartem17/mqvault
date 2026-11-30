import type { JournalTrade } from "@/hooks/use-trades";
import { getSessionGroup, getSessionKey } from "@/lib/time/sessions";
import { DEFAULT_TIMEZONE, dayKey, zonedParts } from "@/lib/time/timezone";
import type { Trade, TradeSession } from "./types";
function toNumber(value: string | number | null | undefined): number | null { if (value == null || value === "") return null; const num = Number(value); return Number.isFinite(num) ? num : null; }
function normalizePair(symbol: string): string { if (!symbol) return ""; if (symbol.includes("/")) return symbol.toUpperCase(); if (/^[A-Z]{6}$/.test(symbol)) return `${symbol.slice(0, 3).toUpperCase()}/${symbol.slice(3).toUpperCase()}`; if (/^[A-Z0-9.-]+USDT$/i.test(symbol)) return `${symbol.slice(0, -4).toUpperCase()}/USDT`; return symbol.toUpperCase(); }
function mapEmotion(value?: string | null): "Calm" | "Angry" | "Neutral" | "Tired" | null { return value === "Calm" || value === "Angry" || value === "Neutral" || value === "Tired" ? value : null; }
/** Planned reward:risk at entry — from the INITIAL stop; the last stop (moved to break-even) would make it meaningless. */
function derivePlannedRR(trade: JournalTrade): number | null { const entry = toNumber(trade.entry_price), stop = toNumber(trade.initial_stop_loss), take = toNumber(trade.take_profit); if (entry === null || stop === null || take === null) return null; const risk = trade.direction === "Short" ? stop - entry : entry - stop; const reward = trade.direction === "Short" ? entry - take : take - entry; return risk > 0 && reward > 0 ? Math.round(reward / risk * 100) / 100 : null; }
/**
 * Mistakes that mean the entry model itself was not followed. Others (fear, early exit, oversize, a re-sweep)
 * are real mistakes but say nothing about the model, so they do not make the trade "model not confirmed".
 */
const MODEL_MISTAKES = new Set(["no setup", "early entry"]);
function inferModelConfirmed(trade: JournalTrade): boolean | null {
  if (typeof trade.review?.followed_plan === "boolean") return trade.review.followed_plan;
  if (MODEL_MISTAKES.has((trade.mistake ?? "").trim().toLowerCase())) return false;
  if (trade.setup || trade.entry_reason) return true;
  return null;
}
/** @param tz zone that decides the trade's calendar date (the user's zone). Sessions do not depend on it. */
export function toStrategyControlTrade(trade: JournalTrade, tz: string = DEFAULT_TIMEZONE): Trade {
  let session: TradeSession | null = null, sessionKey: string | null = null, sessionGroup: string | null = null;
  let date = trade.opened_at.slice(0, 10);
  let closedDate: string | null = trade.closed_at ? trade.closed_at.slice(0, 10) : null;
  let openHour: number | null = null;
  try {
    if (trade.closed_at) closedDate = dayKey(trade.closed_at, tz);
    const local = zonedParts(trade.opened_at, tz);
    openHour = local.hour + local.minute / 60;
    date = dayKey(trade.opened_at, tz); sessionKey = getSessionKey(trade.opened_at); sessionGroup = getSessionGroup(trade.opened_at);
    session = sessionGroup === "asia" ? "Asia" : sessionGroup === "london" ? "London" : sessionGroup === "new_york" ? "NY" : "Other";
  } catch { /* Invalid timestamps remain unclassified. */ }
  return { id: trade.id, accountId: trade.account_id, date, openedAt: trade.opened_at, closedAt: trade.closed_at ?? null, closedDate, openHour, htfBias: trade.htf_bias ?? null, pair: normalizePair(trade.symbol), market: trade.market ?? null, direction: trade.direction === "Short" ? "Short" : "Long", session, sessionKey, sessionGroup, resultR: typeof trade.result_r === "number" ? trade.result_r : null, resultUsd: typeof trade.net_pnl === "number" ? trade.net_pnl : null, grossPnl: typeof trade.gross_pnl === "number" ? trade.gross_pnl : null, netPnl: typeof trade.net_pnl === "number" ? trade.net_pnl : null, riskPct: typeof trade.risk_percent === "number" ? trade.risk_percent : null, plannedRR: derivePlannedRR(trade), emotion: mapEmotion(trade.emotion), modelConfirmed: inferModelConfirmed(trade), setup: trade.setup ?? null, mistake: trade.mistake ?? null, tags: [] };
}
