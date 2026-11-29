"use client";

import { useCallback, useEffect, useState } from "react";
import type { Entitlement } from "@/lib/billing/entitlement";
import type { PlanId, PlanSpec } from "@/lib/billing/plans";

export type BillingInfo = {
  available: boolean;
  enforced: boolean;
  entitlement: Entitlement;
  plans: Record<PlanId, PlanSpec>;
  foundingPrice: { monthly: number; yearly: number };
  founding: { limit: number; taken: number; left: number };
  trialDays: number;
};

/** The signed-in user's plan, trial and prices (ADR 0025). Re-read after a promo code or a grant. */
export function useBilling() {
  const [info, setInfo] = useState<BillingInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/billing", { cache: "no-store", credentials: "same-origin" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? "Billing is temporarily unavailable");
      setInfo(body as BillingInfo); setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Billing is temporarily unavailable"); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API; state is set after the response arrives
  useEffect(() => { void load(); }, [load]);
  return { info, error, reload: load };
}
