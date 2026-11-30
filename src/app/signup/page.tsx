"use client";

import { useEffect, useState } from "react";
import { trackVisit } from "@/components/analytics/visit";
import Link from "next/link";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/request-guard";
import { getBrowserTimeZone } from "@/lib/time/timezone";
import { useI18n } from "@/components/providers/i18n-provider";
import { AuthCard, AuthInput, AuthMessage, AuthSubmit, authLinkClass, useAuthRequest } from "@/components/auth/auth-form";
import { VerifyCode } from "@/components/auth/verify-code";
import { CaptchaBox, useCaptcha } from "@/components/auth/turnstile";
import { PasswordStrength, type OtpStatus } from "@/components/ui/otp-input";
import { passwordStrength } from "@/lib/auth/password-strength";

export default function SignupPage() {
  // Funnel step after the landing (ADR 0026): no cookie, a random id per page load.
  useEffect(() => { trackVisit("page_view", { path: "/signup" }); }, []);
  const { t, locale } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [sentTo, setSentTo] = useState("");
  const { busy, error, setError, send, settle, guard } = useAuthRequest();
  const [codeStatus, setCodeStatus] = useState<OtpStatus>("idle");
  const captcha = useCaptcha();
  const strength = passwordStrength(password);
  const strengthLabel = [t("At least 10 characters. A long phrase is better than a short complex password."), t("Weak password"), t("Fair password"), t("Good password"), t("Strong password")][strength];

  async function submit() {
    if (password.length < PASSWORD_MIN_LENGTH) { setError(t("Password must be at least 10 characters")); return; }
    if (password !== repeat) { setError(t("Passwords do not match")); return; }
    if (!captcha.ready) return;
    // Invite and referral links: /signup?invite=…&ref=… (ADR 0025); the server validates both.
    const link = new URLSearchParams(window.location.search);
    const result = await send("/api/auth/signup", { email, password, locale, timezone: getBrowserTimeZone(), captchaToken: captcha.token, invite: link.get("invite") ?? undefined, ref: link.get("ref") ?? undefined });
    captcha.reset();
    if (!result.ok) return;
    if (result.data.confirm === false) { window.location.assign("/"); return; }
    setSentTo(email.trim()); settle();
  }

  const footer = <>{t("Already have an account?")} <Link href="/login" className={authLinkClass}>{t("Sign in")}</Link>
    <span className="mt-2 block text-xs">{t("Creating an account means you accept these documents:")} <Link href="/terms" className={authLinkClass}>{t("Terms of Use")}</Link> · <Link href="/privacy" className={authLinkClass}>{t("Privacy Policy")}</Link></span></>;
  if (sentTo) {
    return (
      <AuthCard title={codeStatus === "success" ? t("Verified successfully") : t("Let's verify your email")} tone={codeStatus === "success" ? "success" : undefined} footer={codeStatus === "success" ? undefined : footer}>
        <VerifyCode email={sentTo} onStatus={setCodeStatus} onVerified={() => window.location.assign("/")} />
        {codeStatus !== "success" && <p className="text-center text-xs text-muted-foreground">{t("If you already have an account with this e-mail, sign in or reset the password instead.")}</p>}
      </AuthCard>
    );
  }
  return (
    <AuthCard tabs="signup" title={t("Create an account")} subtitle={t("Closed beta: registration is open to invited e-mail addresses.")} footer={footer}>
      <form onSubmit={guard(submit)} className="space-y-4" noValidate>
        <AuthInput label={t("E-mail")} type="email" name="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} autoFocus required value={email} onChange={event => setEmail(event.target.value)} />
        <AuthInput label={t("Password")} type="password" name="new-password" autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} value={password} onChange={event => setPassword(event.target.value)} />
        <PasswordStrength score={strength} label={strengthLabel} />
        <AuthInput label={t("Repeat the password")} type="password" name="repeat-password" autoComplete="new-password" required value={repeat} onChange={event => setRepeat(event.target.value)} />
        <CaptchaBox captcha={captcha} />
        {error && <AuthMessage tone="error">{error}</AuthMessage>}
        <AuthSubmit busy={busy || !captcha.ready}>{busy ? t("Creating the account…") : t("Create an account")}</AuthSubmit>
      </form>
    </AuthCard>
  );
}
