"use client";
import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { Segmented } from "@/components/ui/segmented";
import { useI18n } from "@/components/providers/i18n-provider";
import { msg } from "@/lib/i18n/core";
import type { ConflictKey, SystemConflict } from "@/lib/strategy-control/trading-system";

type Pending = { id: string; accountId: string; name: string; conflicts: SystemConflict[]; clamped: ConflictKey[] };
type Pick = "strategy" | "playbook";
const KEY_LABEL: Record<ConflictKey, string> = { maxTradesPerDay: msg("Trades per day"), maxLossesPerDay: msg("Stops per day"), minRR: msg("Minimum RR") };

/**
 * One-time move of the old Playbook into the account strategies (ADR 0033). Shown only while some strategy
 * has no trading-system settings yet; where the numbers differ the owner picks which to keep.
 */
export function PlaybookMigrationCard({ onMoved }: { onMoved: () => void }) {
  const { t } = useI18n();
  const [pending, setPending] = useState<Pending[] | null>(null);
  const [picks, setPicks] = useState<Record<string, Partial<Record<ConflictKey, Pick>>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/strategies/playbook-migration", { cache: "no-store" });
      if (!response.ok) return;
      const body = await response.json() as { hasPlaybook: boolean; strategies: Pending[] };
      setPending(body.hasPlaybook ? body.strategies : []);
    } catch { /* The card is optional: no answer, no card. */ }
  }, []);
  useEffect(() => { const timer = window.setTimeout(load, 0); return () => window.clearTimeout(timer); }, [load]);

  if (!pending?.length) return null;
  const conflicts = pending.filter(item => item.conflicts.length);

  async function move() {
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/strategies/playbook-migration", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ choices: picks }) });
      if (!response.ok) throw new Error();
      setPending([]);
      onMoved();
    } catch {
      setError(t("Could not move the Playbook. Strategies already moved stay moved; try again for the rest."));
    } finally { setBusy(false); }
  }

  return <section className="rounded-2xl border border-primary/30 bg-primary/5 p-4 space-y-3" aria-labelledby="playbook-move-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id="playbook-move-title" className="text-sm font-semibold flex items-center gap-2"><ArrowRightLeft className="w-4 h-4 text-primary" />{t("Move the Playbook into your strategies")}</h2>
        <p className="text-xs text-muted-foreground mt-1">{t("Rules now live in one place: the account strategy. Windows, the risk ladder and plan checks are added to {count} strategies; nothing you set in a strategy is overwritten.", { count: pending.length })}</p>
      </div>
      <Button size="sm" onClick={move} loading={busy}>{t("Move")}</Button>
    </div>
    {conflicts.length > 0 && <div className="space-y-2">
      <p className="text-xs font-medium">{t("These numbers differ. Pick which to keep:")}</p>
      {conflicts.map(item => <div key={item.id} className="rounded-xl border border-border bg-background/60 p-3 space-y-2">
        <div className="text-xs font-semibold truncate">{item.name}</div>
        {item.conflicts.map(conflict => <div key={conflict.key} className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{t(KEY_LABEL[conflict.key])}</span>
          <Segmented size="xs" aria-label={t(KEY_LABEL[conflict.key])} value={picks[item.id]?.[conflict.key] ?? "strategy"}
            onChange={pick => setPicks(current => ({ ...current, [item.id]: { ...current[item.id], [conflict.key]: pick } }))}
            options={[{ value: "strategy" as Pick, label: t("Strategy: {value}", { value: conflict.strategy }) }, { value: "playbook" as Pick, label: t("Playbook: {value}", { value: conflict.playbook }) }]} />
        </div>)}
      </div>)}
    </div>}
    {pending.some(item => item.clamped.length) && <p className="text-xs text-muted-foreground">{t("Some Playbook values were above what a strategy rule allows and were brought to the limit.")}</p>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </section>;
}
