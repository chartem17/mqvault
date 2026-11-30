import type { MetadataRoute } from "next";

/**
 * Closed beta: nothing is indexed. On launch set SITE_INDEXING=1 (Vercel, Production only): search engines then
 * see the landing and the legal pages, never the workspace or the API.
 */
export default function robots(): MetadataRoute.Robots {
  if (process.env.SITE_INDEXING !== "1") return { rules: [{ userAgent: "*", disallow: "/" }] };
  const site = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return {
    rules: [{ userAgent: "*", allow: ["/$", "/landing", "/terms", "/privacy", "/cookies", "/risk-disclosure", "/opengraph-image", "/landing/opengraph-image"], disallow: "/" }],
    ...(site ? { sitemap: `${site}/sitemap.xml` } : {}),
  };
}
