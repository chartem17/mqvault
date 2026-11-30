import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";
import { signupMode } from "@/lib/auth/provision";

export const metadata: Metadata = {
  title: "Trade Vault — a trading journal that keeps you to your rules",
  description: "Checklist before every entry, statistics in R, prop limits on the firm's clock, MT5 sync. 30 days of Pro free.",
  openGraph: { type: "website", siteName: "Trade Vault", title: "Trade Vault — trade by your rules", description: "A trading journal that checks every entry against your checklist and counts what broken rules cost in R." },
  twitter: { card: "summary_large_image" },
};
// Reads the sign-up mode on every request (it changes with an environment variable, not a deploy of code).
export const dynamic = "force-dynamic";

/** Public front page. Signed-out visitors of "/" see it at the same address (src/proxy.ts). */
export default function Landing() {
  return <LandingPage signupOpen={signupMode(process.env.AUTH_SIGNUP_MODE) === "open"} />;
}
