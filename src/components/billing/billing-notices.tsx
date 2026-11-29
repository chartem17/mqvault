"use client";

import { useEffect, useState } from "react";
import { track } from "@/components/analytics/track";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { Lock, Sparkles } from "lucide-react";
import { useBilling } from "@/hooks/use-billing";
import { useI18n } from "@/components/providers/i18n-provider";
import { Button } from "@/components/ui/primitives";
import { dialogSurface, DIALOG_BACKDROP } from "@/components/ui/dialog-styles";

type Refusal = { code: "read_only" | "upgrade_required" | "account_limit"; feature?: string };
const EVENT = "mqvault:plan-refusal";
const CODES = new Set(["read_only", "upgrade_required", "account_limit"]);
let patched = false;

/**
 * Watches API answers for a plan refusal (HTTP 402 with a billing code, src/lib/billing/server.ts) and opens one
 * explanation window, wherever the request came from. Reads a copy of the answer; the caller still gets it unchanged.
 */
function watchRefusals() {
  if (patched || typeof window === "undefined") return;
  patched = true;
  const original = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const response = await original(...args);
    if (response.status === 402) {
      response.clone().json().then((body: { code?: string; feature?: string }) => {
        if (body && typeof body.code === "string" && CODES.has(body.code)) window.dispatchEvent(new CustomEvent<Refusal>(EVENT, { detail: { code: body.code as Refusal["code"], feature: body.feature } }));
      }).catch(() => { /* not JSON: nothing to show */ });
    }
    return response;
  };
}

/** Trial banner (last 7 days and after the end) and the "this needs a plan" window. Silent while billing is not enforced. */
export function BillingNotices() {
  const { t, tn } = useI18n();
  const { info, reload } = useBilling();
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  useEffect(() => {
    watchRefusals();
    const onRefusal = (event: Event) => { const detail = (event as CustomEvent<Refusal>).detail; setRefusal(detail); track("upgrade_dialog_shown", { reason: detail.code }); void reload(); };
    window.addEventListener(EVENT, onRefusal);
    return () => window.removeEventListener(EVENT, onRefusal);
  }, [reload]);

  const ent = info?.enforced ? info.entitlement : null;
  const banner = ent && (ent.state === "expired" || (ent.state === "trial" && ent.daysLeft !== null && ent.daysLeft <= 7));

  const title = refusal?.code === "read_only" ? t("Your trial has ended") : refusal?.code === "account_limit" ? t("Account limit reached") : t("This is part of Pro");
  const text = refusal?.code === "read_only"
    ? t("Everything you have is still here: view, filter and export it any time. Choose a plan to add trades and change data again.")
    : refusal?.code === "account_limit" ? t("Core includes 2 trading accounts. Pro has no limit — handy for several prop challenges.")
      : t("Automatic MT5 sync, unlimited accounts, news impact and the Telegram bot are in Pro.");

  return <>
    {banner && <div role="status" className={`mx-3 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm sm:mx-6 ${ent.state === "expired" ? "border-[var(--color-red)]/40 bg-[var(--color-red)]/5" : "border-primary/30 bg-primary/5"}`}>
      <span className="flex items-center gap-2 text-foreground">{ent.state === "expired" ? <Lock className="h-4 w-4" aria-hidden="true" /> : <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />}
        {ent.state === "expired" ? t("Trial ended — your data is read-only.") : tn(ent.daysLeft ?? 0, "{count} day of the trial left.", "{count} days of the trial left.")}</span>
      <Link href="/pricing" className="inline-flex min-h-8 items-center rounded-xl bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90">{t("Choose a plan")}</Link>
    </div>}
    <Dialog.Root open={refusal !== null} onOpenChange={open => { if (!open) setRefusal(null); }}>
      <Dialog.Portal>
        <Dialog.Overlay className={`${DIALOG_BACKDROP} fixed inset-0 z-50`} />
        <Dialog.Content className={dialogSurface("fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 p-6 focus:outline-none")}>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Sparkles className="h-5 w-5" aria-hidden="true" /></div>
          <Dialog.Title className="mt-4 text-lg font-semibold text-foreground">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-sm leading-6 text-muted-foreground">{text}</Dialog.Description>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Dialog.Close asChild><Button variant="secondary" type="button">{t("Not now")}</Button></Dialog.Close>
            <Link href="/pricing" onClick={() => setRefusal(null)} className="inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90">{t("See plans")}</Link>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>;
}
