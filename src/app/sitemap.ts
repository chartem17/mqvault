import type { MetadataRoute } from "next";

/** Public pages for search engines (only served while SITE_INDEXING=1; empty otherwise). */
export default function sitemap(): MetadataRoute.Sitemap {
  const site = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  if (process.env.SITE_INDEXING !== "1" || !site) return [];
  return ["", "/terms", "/privacy", "/cookies", "/risk-disclosure"].map(path => ({ url: `${site}${path}`, changeFrequency: path ? "yearly" : "weekly", priority: path ? 0.3 : 1 }));
}
