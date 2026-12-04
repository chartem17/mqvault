-- Market feed from the owner's server MT5 (ADR 0030): live quotes of the 28 pairs + XAUUSD and H1/D1 candles of the
-- USD legs for the currency strength indicator. Shared reference data written only by POST /api/market/sync with the
-- service key. Like the calendar, the feed is the owner's during the closed beta (data licensed for private use).
-- New tables only; nothing existing changes.

CREATE TABLE public.market_quotes (
  symbol text PRIMARY KEY CHECK (symbol ~ '^[A-Z]{6}$'),
  bid numeric NOT NULL CHECK (bid > 0),
  ask numeric NOT NULL CHECK (ask >= bid),
  quote_time timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.market_bars (
  symbol text NOT NULL CHECK (symbol ~ '^[A-Z]{6}$'),
  timeframe text NOT NULL CHECK (timeframe IN ('H1', 'D1')),
  open_time timestamptz NOT NULL,
  open numeric NOT NULL CHECK (open > 0),
  high numeric NOT NULL,
  low numeric NOT NULL CHECK (low > 0),
  close numeric NOT NULL CHECK (close > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (symbol, timeframe, open_time),
  CHECK (high >= low AND open BETWEEN low AND high AND close BETWEEN low AND high)
);
-- The calculation reads one timeframe for a time window across all symbols.
CREATE INDEX market_bars_timeframe_time_idx ON public.market_bars (timeframe, open_time);

ALTER TABLE public.market_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_bars ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.market_quotes, public.market_bars FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.market_quotes, public.market_bars TO service_role;

-- Read: the installation owner only (the same rule as news_events, ADR 0018).
GRANT SELECT ON public.market_quotes, public.market_bars TO authenticated;
CREATE POLICY market_quotes_read_owner ON public.market_quotes FOR SELECT TO authenticated USING ((SELECT private.current_app_user_is_owner()));
CREATE POLICY market_bars_read_owner ON public.market_bars FOR SELECT TO authenticated USING ((SELECT private.current_app_user_is_owner()));
