"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StrengthPayload } from "@/lib/market/market-feed";

type StrengthState = "loading" | "ready" | "error";

/** Currency strength for D, W and M at once (ADR 0030); one request so the D/W/M sync badge is always available. */
export function useCurrencyStrength(refreshMs = 30_000) {
  const [data, setData] = useState<StrengthPayload | null>(null);
  const [state, setState] = useState<StrengthState>("loading");
  const busy = useRef(false);
  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const response = await fetch("/api/market/strength?period=all", { cache: "no-store" });
      if (!response.ok) throw new Error(`Strength API HTTP ${response.status}`);
      setData(await response.json() as StrengthPayload);
      setState("ready");
    } catch {
      setState("error");
    } finally {
      busy.current = false;
    }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(load, 0);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, refreshMs);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load, refreshMs]);
  return { data, state, refresh: load };
}
