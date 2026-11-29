import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: "Trade Vault — a trading journal that keeps you to your rules",
  description: "Checklist before every entry, statistics in R, prop limits on the firm's clock, MT5 sync. 30 days of Pro free.",
};

/** Public front page. Signed-out visitors of "/" see it at the same address (src/proxy.ts). */
export default function Landing() {
  return <LandingPage />;
}
