/**
 * Canonical market symbols of MQVault (ADR 0032 §7): one broker-independent name per instrument, shared by the MT5
 * feed (`POST /api/market/sync`), the market tables (`symbol ~ '^[A-Z0-9]{3,12}$'`), the news ↔ price windows and the
 * matching of the owner's prop symbols (NDX100, DJI30cash, GER40.m …) to the server's candles.
 *
 * Pure, no React, no database.
 */

export type SymbolClass = "fx" | "metal" | "index";
export type MarketSymbol = {
  /** Canonical name: A–Z and 0–9, 3–12 characters. */
  symbol: string;
  class: SymbolClass;
  /** Calendar currencies whose releases move it (both legs for FX, USD for metals, home currency for an index). */
  currencies: readonly string[];
  /** Other names brokers use for the same instrument (suffixes such as ".m", "cash" are stripped before matching). */
  aliases: readonly string[];
};

export const CANONICAL_SYMBOL = /^[A-Z0-9]{3,12}$/;
const FIAT = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "JPY"] as const;

const FX: MarketSymbol[] = FIAT.flatMap((base, i) => FIAT.slice(i + 1).map(quote => ({ symbol: `${base}${quote}`, class: "fx" as const, currencies: [base, quote], aliases: [] })));
const METALS: MarketSymbol[] = [
  { symbol: "XAUUSD", class: "metal", currencies: ["USD"], aliases: ["GOLDUSD"] },
  { symbol: "XAGUSD", class: "metal", currencies: ["USD"], aliases: ["SILVER", "SILVERUSD"] },
];
const INDICES: MarketSymbol[] = [
  { symbol: "US100", class: "index", currencies: ["USD"], aliases: ["NDX100", "NAS100", "USTEC", "NDX", "NASDAQ100", "USTECH100", "US100"] },
  { symbol: "US30", class: "index", currencies: ["USD"], aliases: ["DJI30", "DJ30", "WS30", "DOW30", "USA30", "US30"] },
  { symbol: "US500", class: "index", currencies: ["USD"], aliases: ["SPX500", "SP500", "SPX", "USA500", "US500"] },
  { symbol: "GER40", class: "index", currencies: ["EUR"], aliases: ["DE40", "DAX40", "GER30", "DE30", "DAX", "GERMANY40"] },
  { symbol: "UK100", class: "index", currencies: ["GBP"], aliases: ["FTSE100", "UKX", "FTSE"] },
  { symbol: "JP225", class: "index", currencies: ["JPY"], aliases: ["JPN225", "NIKKEI225", "NIK225", "JP225"] },
];

export const MARKET_SYMBOLS: readonly MarketSymbol[] = [...FX, ...METALS, ...INDICES];
const BY_NAME = new Map<string, MarketSymbol>();
for (const item of MARKET_SYMBOLS) for (const name of [item.symbol, ...item.aliases]) BY_NAME.set(name, item);

/**
 * Instruments that get M5 candles around releases (ADR 0032, owner 2026-12-06: option B, + UK100 and JP225):
 * the 7 USD legs, gold, silver and six indices. Crosses are derived from the legs.
 */
export const NEWS_PRICE_SYMBOLS: readonly string[] = ["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDCAD", "USDCHF", "USDJPY", "XAUUSD", "XAGUSD", "US100", "US30", "US500", "GER40", "UK100", "JP225"];

/** A broker's spelling → upper case without suffixes: "eurusd.m" → "EURUSD", "DJI30cash" → "DJI30", "EUR/USD" → "EURUSD". */
export function cleanBrokerSymbol(raw: string): string {
  const head = (raw ?? "").toUpperCase().trim().split(/[.\-_ #]/)[0].replace("/", "").replace(/[^A-Z0-9]/g, "");
  return head.length > 6 ? head.replace(/(CASH|SPOT|PRO|ECN|RAW|MICRO|MINI)$/, "") : head;
}

/** The catalogue entry for any broker spelling, or null when MQVault does not know the instrument. */
export function lookupSymbol(raw: string): MarketSymbol | null {
  return BY_NAME.get(cleanBrokerSymbol(raw)) ?? null;
}

/** Canonical name for any broker spelling, or null. */
export function canonicalSymbol(raw: string): string | null {
  return lookupSymbol(raw)?.symbol ?? null;
}
