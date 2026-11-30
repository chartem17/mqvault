"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button, Input, Select } from "@/components/ui/primitives";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/components/providers/i18n-provider";
import { msg, type Vars } from "@/lib/i18n/core";
import { CUSTOM_PRESETS, FACTS, OPERATORS, factDefinition, type Condition, type CustomRule, type FactKey, type Operator } from "@/lib/strategy-control/custom-rules";

type T = (text: string, vars?: Vars) => string;
const OP_LABEL: Record<Operator, string> = { lt: "<", lte: "≤", gt: ">", gte: "≥", eq: "=", in: msg("is one of"), not_in: msg("is not one of"), is: msg("is") };
const DAY_LABEL: Record<string, string> = { Mon: msg("Mon"), Tue: msg("Tue"), Wed: msg("Wed"), Thu: msg("Thu"), Fri: msg("Fri"), Sat: msg("Sat"), Sun: msg("Sun") };

/** "Minutes since the last closed loss < 30 min", in the reader's language. */
export function describeCondition(condition: Condition, t: T): string {
  const fact = factDefinition(condition.fact);
  const value = Array.isArray(condition.value)
    ? condition.value.map(item => (condition.fact === "weekday" ? t(DAY_LABEL[item] ?? item) : item)).join(", ")
    : typeof condition.value === "boolean" ? (condition.value ? t("yes") : t("no"))
    : `${condition.value}${fact.unit ? ` ${fact.unit}` : ""}`;
  return `${t(fact.label)} ${t(OP_LABEL[condition.op])} ${value}`;
}
export function describeRule(rule: CustomRule, t: T): string {
  return rule.conditions.map(condition => describeCondition(condition, t)).join(` ${t("and")} `);
}

const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
function defaultCondition(fact: FactKey): Condition {
  const kind = factDefinition(fact).kind;
  if (kind === "number") return { fact, op: "gte", value: 1 };
  if (kind === "yesno") return { fact, op: "is", value: false };
  if (kind === "choice") return { fact, op: "in", value: [factDefinition(fact).options?.[0] ?? ""] };
  return { fact, op: "in", value: [] };
}

function ConditionRow({ condition, onChange, onRemove, canRemove }: { condition: Condition; onChange: (next: Condition) => void; onRemove: () => void; canRemove: boolean }) {
  const { t } = useI18n();
  const fact = factDefinition(condition.fact);
  return <div className="grid gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.7fr)_minmax(0,1fr)_auto] sm:items-center">
    <Select aria-label={t("Fact")} value={condition.fact} onChange={event => onChange(defaultCondition(event.target.value as FactKey))}>
      {FACTS.map(item => <option key={item.key} value={item.key}>{t(item.label)}</option>)}
    </Select>
    <Select aria-label={t("Comparison")} value={condition.op} onChange={event => onChange({ ...condition, op: event.target.value as Operator })}>
      {OPERATORS[fact.kind].map(op => <option key={op} value={op}>{t(OP_LABEL[op])}</option>)}
    </Select>
    {fact.kind === "number" && <Input aria-label={t("Value")} type="number" step="any" value={typeof condition.value === "number" ? condition.value : 0} onChange={event => onChange({ ...condition, value: Number(event.target.value) })} />}
    {fact.kind === "yesno" && <Select aria-label={t("Value")} value={String(condition.value)} onChange={event => onChange({ ...condition, value: event.target.value === "true" })}><option value="true">{t("yes")}</option><option value="false">{t("no")}</option></Select>}
    {fact.kind === "choice" && <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Value")}>{fact.options?.map(option => {
      const list = Array.isArray(condition.value) ? condition.value : [];
      const on = list.includes(option);
      return <button key={option} type="button" aria-pressed={on} onClick={() => onChange({ ...condition, value: on ? list.filter(item => item !== option) : [...list, option] })} className={`min-h-9 rounded-lg border px-2.5 text-xs ${on ? "border-primary/50 bg-primary/15 text-primary" : "border-border text-muted-foreground hover:bg-accent"}`}>{condition.fact === "weekday" ? t(DAY_LABEL[option]) : option}</button>;
    })}</div>}
    {fact.kind === "text" && <Input aria-label={t("Value")} placeholder={t("Comma-separated")} value={Array.isArray(condition.value) ? condition.value.join(", ") : ""} onChange={event => onChange({ ...condition, value: event.target.value.split(",").map(item => item.trim()).filter(Boolean) })} />}
    <Button variant="ghost" size="icon" aria-label={t("Remove condition")} disabled={!canRemove} onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>
    {fact.hint && <p className="m-0 text-xs text-muted-foreground sm:col-span-4">{t(fact.hint)}</p>}
  </div>;
}

/**
 * Own rules of a strategy: "forbidden when" + conditions on facts the site computes from the trades.
 * Ready-made examples add a filled rule the trader can adjust.
 */
export function CustomRulesEditor({ rules, onChange }: { rules: CustomRule[]; onChange: (next: CustomRule[]) => void }) {
  const { t } = useI18n();
  const update = (id: string, patch: (rule: CustomRule) => CustomRule) => onChange(rules.map(rule => (rule.id === id ? patch(rule) : rule)));
  const add = (name: string, conditions: Condition[]) => onChange([...rules, { id: newId(), name, enabled: true, conditions: conditions.map(condition => ({ ...condition, value: Array.isArray(condition.value) ? [...condition.value] : condition.value })) }]);
  return <section className="space-y-4" aria-labelledby="own-rules-title">
    <div>
      <h3 id="own-rules-title" className="m-0 text-base font-semibold">{t("Own rules")}</h3>
      <p className="m-0 mt-1 text-sm leading-6 text-muted-foreground">{t("Describe when a trade breaks your system. The site checks every trade by itself from its time, what had happened that day before the entry, what else was open and how long it lasted — nothing to tick on each trade.")}</p>
    </div>
    <div className="flex flex-wrap gap-2">{CUSTOM_PRESETS.map(preset => <Button key={preset.name} variant="secondary" size="sm" onClick={() => add(t(preset.name), preset.conditions)}><Plus className="h-3.5 w-3.5" aria-hidden="true" />{t(preset.name)}</Button>)}
      <Button variant="ghost" size="sm" onClick={() => add(t("New rule"), [defaultCondition("minutesSinceLoss")])}><Plus className="h-3.5 w-3.5" aria-hidden="true" />{t("Empty rule")}</Button></div>
    {rules.map(rule => <div key={rule.id} className="space-y-3 rounded-2xl border border-border bg-muted/20 p-4">
      <div className="flex items-center gap-3">
        <Input aria-label={t("Rule name")} value={rule.name} maxLength={80} onChange={event => update(rule.id, current => ({ ...current, name: event.target.value }))} className="flex-1" />
        <Switch isSelected={rule.enabled} onChange={enabled => update(rule.id, current => ({ ...current, enabled }))} aria-label={t("Rule enabled")} />
        <Button variant="ghost" size="icon" aria-label={t("Delete rule")} onClick={() => onChange(rules.filter(item => item.id !== rule.id))}><Trash2 className="h-4 w-4" /></Button>
      </div>
      <p className="m-0 text-xs font-medium text-muted-foreground">{t("Broken when all of these hold:")}</p>
      {rule.conditions.map((condition, index) => <ConditionRow key={index} condition={condition} canRemove={rule.conditions.length > 1}
        onChange={next => update(rule.id, current => ({ ...current, conditions: current.conditions.map((item, i) => (i === index ? next : item)) }))}
        onRemove={() => update(rule.id, current => ({ ...current, conditions: current.conditions.filter((_, i) => i !== index) }))} />)}
      {rule.conditions.length < 5 && <Button variant="ghost" size="sm" onClick={() => update(rule.id, current => ({ ...current, conditions: [...current.conditions, defaultCondition("hour")] }))}><Plus className="h-3.5 w-3.5" aria-hidden="true" />{t("Add condition")}</Button>}
    </div>)}
  </section>;
}
