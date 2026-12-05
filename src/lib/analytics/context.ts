/**
 * Coarse facts about a request for product analytics (ADR 0031): country, device class, browser, system and
 * language. Read on our server from headers the browser and Vercel send anyway; nothing is stored on the device
 * and the IP address itself is never passed on.
 */
export type RequestContext = {
  country?: string;
  device?: "Mobile" | "Tablet" | "Desktop";
  browser?: string;
  os?: string;
  language?: string;
  host?: string;
};

type HeaderReader = (name: string) => string | null | undefined;

/** Vercel's two-letter country code (`x-vercel-ip-country`). "XX"/"T1" mean unknown or Tor. */
export function countryFrom(value: string | null | undefined): string | undefined {
  const code = (value ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : undefined;
}

export function deviceFrom(userAgent: string): RequestContext["device"] {
  if (!userAgent) return undefined;
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(userAgent)) return "Tablet";
  if (/Mobi|iPhone|iPod|Android|Windows Phone|Opera Mini/i.test(userAgent)) return "Mobile";
  return "Desktop";
}

export function browserFrom(userAgent: string): string | undefined {
  if (!userAgent) return undefined;
  if (/Edg\//.test(userAgent)) return "Edge";
  if (/OPR\/|Opera/.test(userAgent)) return "Opera";
  if (/SamsungBrowser/.test(userAgent)) return "Samsung Internet";
  if (/YaBrowser/.test(userAgent)) return "Yandex";
  if (/Firefox\/|FxiOS/.test(userAgent)) return "Firefox";
  if (/Chrome\/|CriOS/.test(userAgent)) return "Chrome";
  if (/Safari\//.test(userAgent)) return "Safari";
  return "Other";
}

export function osFrom(userAgent: string): string | undefined {
  if (!userAgent) return undefined;
  if (/iPhone|iPad|iPod/.test(userAgent)) return "iOS";
  if (/Android/.test(userAgent)) return "Android";
  if (/Windows/.test(userAgent)) return "Windows";
  if (/Mac OS X|Macintosh/.test(userAgent)) return "macOS";
  if (/CrOS/.test(userAgent)) return "ChromeOS";
  if (/Linux/.test(userAgent)) return "Linux";
  return "Other";
}

/** The browser's first language as a two-letter code: "uk-UA,uk;q=0.9,en" → "uk". */
export function languageFrom(value: string | null | undefined): string | undefined {
  const first = (value ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  const code = first.split(/[-;]/)[0];
  return /^[a-z]{2,3}$/.test(code) ? code : undefined;
}

function hostFrom(value: string | null | undefined): string | undefined {
  const host = (value ?? "").trim().toLowerCase();
  return /^[a-z0-9.-]{1,100}(:\d{1,5})?$/.test(host) ? host : undefined;
}

export function requestContext(header: HeaderReader): RequestContext {
  const userAgent = (header("user-agent") ?? "").slice(0, 400);
  const context: RequestContext = {
    country: countryFrom(header("x-vercel-ip-country")),
    device: deviceFrom(userAgent),
    browser: browserFrom(userAgent),
    os: osFrom(userAgent),
    language: languageFrom(header("accept-language")),
    host: hostFrom(header("x-forwarded-host") ?? header("host")),
  };
  for (const key of Object.keys(context) as (keyof RequestContext)[]) if (context[key] === undefined) delete context[key];
  return context;
}

/** A UUID (PostHog wants v7 for `$session_id`); anything else is dropped. */
export function sessionIdFrom(value: unknown): string | undefined {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : undefined;
}
