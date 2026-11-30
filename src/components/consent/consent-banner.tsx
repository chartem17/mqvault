"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Cookie } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { useI18n } from "@/components/providers/i18n-provider";
import { onConsentOpen, openConsentSettings, saveConsent, useConsent } from "./consent-store";
import type { ConsentChoice } from "@/lib/consent/consent";

/**
 * The cookie choice (ADR 0030), on every page until the visitor answers; "Cookie settings" in the footer opens it
 * again. Both answers are one equal click. Not a modal: the page stays usable behind it.
 */
export function ConsentBanner() {
  const { t } = useI18n();
  const consent = useConsent();
  const [reopened, setReopened] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => onConsentOpen(() => setReopened(true)), []);
  useEffect(() => { if (reopened) first.current?.focus(); }, [reopened]);

  const open = consent === null || reopened;
  if (consent === undefined || !open) return null;
  const choose = (choice: ConsentChoice) => { saveConsent(choice); setReopened(false); };

  return <section role="region" aria-label={t("Cookie consent")} className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[95] mx-auto max-w-xl rounded-2xl border border-border bg-card/95 p-4 text-foreground shadow-2xl backdrop-blur sm:inset-x-auto sm:left-4 sm:mx-0 sm:p-5">
    <div className="flex items-start gap-3">
      <Cookie className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 space-y-1.5">
        <h2 className="m-0 text-sm font-semibold">{t("Cookies on Trade Vault")}</h2>
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">
          {t("Necessary cookies keep you signed in. With your permission we also use analytics cookies to count return visits. No advertising cookies.")}{" "}
          <Link href="/cookies" className="text-foreground underline underline-offset-2">{t("Cookie Policy")}</Link>
        </p>
        {consent && <p className="m-0 text-xs text-muted-foreground">{consent === "granted" ? t("Now: analytics cookies allowed.") : t("Now: necessary cookies only.")}</p>}
      </div>
    </div>
    <div className="mt-4 grid grid-cols-2 gap-2">
      <Button ref={first} variant="secondary" size="lg" onClick={() => choose("denied")}>{t("Necessary only")}</Button>
      <Button size="lg" onClick={() => choose("granted")}>{t("Allow all")}</Button>
    </div>
  </section>;
}

/** A footer link-style button that brings the banner back. */
export function ConsentSettingsButton({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  return <button type="button" onClick={openConsentSettings} className={`underline underline-offset-2 hover:text-foreground ${className}`}>{t("Cookie settings")}</button>;
}
