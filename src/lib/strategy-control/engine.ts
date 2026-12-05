import { msg, translate, type Vars } from "../i18n/core";
import { ruleEvaluators, ruleLibrary, type EvaluationOutput } from "./rule-library";
import { evaluateCustom, tradeFacts } from "./custom-rules";
import { DEFAULT_BREAKEVEN_R, outcomeCounts } from "../journal/trade-outcome";
import type {
  RuleFinding,
  StrategyAnalysis,
  StrategyProfile,
  Trade,
} from "./types";

const round = (value: number, digits = 2) => Number(value.toFixed(digits));

function resolveStatus(
  violations: number,
  sampleSize: number,
  impactR: number,
) {
  const impactStatus =
    violations === 0
      ? "unknown"
      : impactR < 0
        ? "negative"
        : impactR > 0
          ? "positive"
          : "neutral";

  if (sampleSize === 0) {
    return { status: "no_data", confidence: "low", impactStatus } as const;
  }

  if (violations === 0) {
    return {
      status: "ok",
      confidence: sampleSize >= 5 ? "high" : "low",
      impactStatus,
    } as const;
  }

  if (sampleSize < 5) {
    return { status: "insufficient", confidence: "low", impactStatus } as const;
  }

  const confidence =
    sampleSize >= 20 ? "high" : sampleSize >= 10 ? "medium" : "low";
  const status = impactR < 0 && violations >= 3 ? "critical" : "warning";
  return { status, confidence, impactStatus } as const;
}

type Translate = (text: string, vars?: Vars) => string;
const english: Translate = (text, vars) => translate(null, text, vars);
const signedR = (value: number) => `${value >= 0 ? "+" : ""}${value}R`;

function buildRecommendation(
  tr: Translate,
  title: string,
  status: RuleFinding["status"],
  impactStatus: RuleFinding["impactStatus"],
  confidence: RuleFinding["confidence"],
  compliantAvgR: number | null,
  violatedAvgR: number | null,
) {
  if (status === "ok" || status === "insufficient" || status === "no_data") return null;

  const comparison =
    compliantAvgR !== null && violatedAvgR !== null
      ? ` ${tr(msg("Followed: {followed}, violated: {violated}."), { followed: signedR(compliantAvgR), violated: signedR(violatedAvgR) })}`
      : "";

  const note =
    confidence === "high"
      ? tr(msg("The sample is large enough, but this is correlation, not proof of cause."))
      : confidence === "medium"
        ? tr(msg("The sample is medium — keep watching."))
        : tr(msg("The sample is small — the conclusion is tentative."));

  if (impactStatus === "positive" || impactStatus === "neutral") {
    return `${tr(msg("Rule “{title}” was broken, but no negative impact was found."), { title })}${comparison} ${note} ${tr(msg("Do not drop the rule based on a single period."))}`;
  }

  if (status === "critical") {
    return `${tr(msg("Rule “{title}” is broken systematically and hurts results."), { title })}${comparison} ${note} ${tr(msg("Tighten control before the next report."))}`;
  }

  return `${tr(msg("Rule “{title}” is being broken; the impact is negative but not critical yet."), { title })}${comparison} ${note}`;
}

export function analyzeTrades(
  trades: Trade[],
  strategy: StrategyProfile,
  period: { start: string; end: string },
  /** UI translator; English when omitted. Rule titles are translated too. */
  tr: Translate = english,
  /** Break-even threshold, |R| below it is neither a win nor a loss (ADR 0023). */
  breakevenR: number = DEFAULT_BREAKEVEN_R,
): StrategyAnalysis {
  const knownRTrades = trades.filter((t) => typeof t.resultR === "number");
  const knownRiskTrades = trades.filter((t) => typeof t.riskPct === "number");
  const rrValues = trades
    .map((t) => t.plannedRR)
    .filter((value): value is number => typeof value === "number")
    .sort((a, b) => a - b);

  const totalR = knownRTrades.length
    ? round(knownRTrades.reduce((sum, t) => sum + (t.resultR as number), 0))
    : null;

  // Win rate by the site-wide rule (ADR 0023): wins / (wins + losses), break-even trades are neither.
  const outcomes = outcomeCounts(trades.filter((t) => t.closedAt).map((t) => ({ net_pnl: t.netPnl ?? null, result_r: t.resultR ?? null })), breakevenR);

  const averageRisk = knownRiskTrades.length
    ? round(
        knownRiskTrades.reduce((sum, t) => sum + (t.riskPct as number), 0) /
          knownRiskTrades.length,
      )
    : null;

  const checkedIds = new Set<string>();
  const violatedIds = new Set<string>();
  // Library rules and own rules end up as the same kind of finding.
  type Source = { key: string; ruleType: RuleFinding["ruleType"]; title: string; category: string; needs: string; translatedTitle: string; evaluated: EvaluationOutput };
  const facts = strategy.customRules?.some((rule) => rule.enabled) ? tradeFacts(trades, breakevenR) : null;
  const sources: Source[] = [
    ...strategy.rules.filter((rule) => rule.enabled).map((rule): Source => {
      const definition = ruleLibrary[rule.ruleType];
      return { key: rule.ruleType, ruleType: rule.ruleType, title: definition.title, category: definition.category, needs: tr(definition.needs), translatedTitle: tr(definition.title), evaluated: ruleEvaluators[rule.ruleType]({ trades, params: rule.params, breakevenR }) };
    }),
    ...(strategy.customRules ?? []).filter((rule) => rule.enabled && facts).map((rule): Source => {
      const { checked, broken } = evaluateCustom(rule, trades, facts as NonNullable<typeof facts>);
      const brokenIds = new Set(broken.map((trade) => trade.id));
      const known = (trade: Trade) => typeof trade.resultR === "number";
      const affected = broken.filter(known), compliant = checked.filter((trade) => known(trade) && !brokenIds.has(trade.id));
      const sum = (list: Trade[]) => round(list.reduce((total, trade) => total + (trade.resultR as number), 0));
      return {
        key: `custom:${rule.id}`, ruleType: "custom", title: rule.name, category: "custom", needs: tr(msg("the facts its conditions use")), translatedTitle: rule.name,
        evaluated: { violations: broken.length, affectedTrades: affected.length, impactR: sum(affected), sampleSize: checked.length, compliantImpactR: sum(compliant), compliantCount: compliant.length, evidenceTrades: affected, checkedTradeIds: checked.map((trade) => trade.id), violatedTradeIds: broken.map((trade) => trade.id) },
      };
    }),
  ];
  const findings: RuleFinding[] = sources
    .map(({ key, ruleType, title, category, needs, translatedTitle, evaluated }) => {
      evaluated.checkedTradeIds.forEach((id) => checkedIds.add(id));
      evaluated.violatedTradeIds.forEach((id) => violatedIds.add(id));
      const { status, confidence, impactStatus } = resolveStatus(
        evaluated.violations,
        evaluated.sampleSize,
        evaluated.impactR,
      );

      const compliantAvgR = evaluated.compliantCount
        ? round(evaluated.compliantImpactR / evaluated.compliantCount)
        : null;

      const violatedAvgR = evaluated.affectedTrades
        ? round(evaluated.impactR / evaluated.affectedTrades)
        : null;

      return {
        key,
        ruleType,
        title,
        category,
        complianceStatus: evaluated.violations > 0 ? "violated" : "passed",
        impactStatus,
        confidence,
        status,
        violations: evaluated.violations,
        affectedTrades: evaluated.affectedTrades,
        impactR: evaluated.impactR,
        sampleSize: evaluated.sampleSize,
        compliantCount: evaluated.compliantCount,
        compliantAvgR,
        violatedAvgR,
        evidenceTradeIds: evaluated.evidenceTrades.map((trade) => trade.id),
        violatedTradeIds: evaluated.violatedTradeIds,
        evidenceTrades: evaluated.evidenceTrades,
        message:
          evaluated.sampleSize === 0
            ? tr(msg("No data: no trade in the period has what rule “{title}” needs ({needs})."), { title: translatedTitle, needs })
            : evaluated.violations === 0
              ? tr(msg("No violations: rule “{title}” was followed fully."), { title: translatedTitle })
              : tr(msg("Rule “{title}” was broken {violations} times ({trades} trades)."), { title: translatedTitle, violations: evaluated.violations, trades: evaluated.affectedTrades }),
        recommendation: buildRecommendation(
          tr,
          translatedTitle,
          status,
          impactStatus,
          confidence,
          compliantAvgR,
          violatedAvgR,
        ),
      } satisfies RuleFinding;
    });

  // Only trades some rule could actually check count; a trade no rule had data for is neither clean nor broken.
  const checkedTrades = trades.filter((trade) => checkedIds.has(trade.id));
  const cleanTrades = checkedTrades.filter((trade) => !violatedIds.has(trade.id));
  const compliance = checkedTrades.length
    ? Math.round((cleanTrades.length / checkedTrades.length) * 100)
    : null;

  const disciplineRisk = Math.min(
    100,
    Math.round(
      findings
        .filter((f) => f.impactStatus === "negative")
        .reduce((sum, f) => sum + Math.max(0, -f.impactR) * 10, 0),
    ),
  );

  return {
    strategyId: strategy.id,
    strategyName: strategy.name,
    period,
    trades: trades.length,
    checkedTrades: checkedTrades.length,
    cleanTrades: cleanTrades.length,
    compliance,
    winRate: outcomes.winRate,
    totalR,
    averageR:
      knownRTrades.length && totalR !== null
        ? round(totalR / knownRTrades.length)
        : null,
    averageRisk,
    averagePlannedRR: rrValues.length
      ? round(rrValues.reduce((sum, value) => sum + value, 0) / rrValues.length)
      : null,
    medianPlannedRR: rrValues.length
      ? round(rrValues[Math.floor(rrValues.length / 2)])
      : null,
    disciplineRisk,
    findings,
    recommendations: findings
      .filter((f) => f.recommendation)
      .map((f) => f.recommendation as string),
  };
}
