-- News ↔ price windows (ADR 0032, MQ-31) and the shared symbol format for metals and indices (also used by MQ-32).
-- 1. market_quotes / market_bars accept canonical symbols of 3–12 letters and digits (XAGUSD, US100, GER40, JP225),
--    not only 6 letters. Existing rows already match, so the new checks are validated without rewriting the tables.
-- 2. market_news_bars: M5 (M1 reserved) candles only in windows around red and medium releases, written by
--    POST /api/market/sync with the service key, kept 12 months. Shared reference data like market_bars:
--    read by the installation owner only (ADR 0018), no user_id.
-- Nothing is dropped; no user table changes.

ALTER TABLE public.market_quotes DROP CONSTRAINT IF EXISTS market_quotes_symbol_check;
ALTER TABLE public.market_quotes ADD CONSTRAINT market_quotes_symbol_check CHECK (symbol ~ '^[A-Z0-9]{3,12}$') NOT VALID;
ALTER TABLE public.market_quotes VALIDATE CONSTRAINT market_quotes_symbol_check;

ALTER TABLE public.market_bars DROP CONSTRAINT IF EXISTS market_bars_symbol_check;
ALTER TABLE public.market_bars ADD CONSTRAINT market_bars_symbol_check CHECK (symbol ~ '^[A-Z0-9]{3,12}$') NOT VALID;
ALTER TABLE public.market_bars VALIDATE CONSTRAINT market_bars_symbol_check;

CREATE TABLE public.market_news_bars (
  symbol text NOT NULL CHECK (symbol ~ '^[A-Z0-9]{3,12}$'),
  timeframe text NOT NULL CHECK (timeframe IN ('M5', 'M1')),
  open_time timestamptz NOT NULL,
  open numeric NOT NULL CHECK (open > 0),
  high numeric NOT NULL,
  low numeric NOT NULL CHECK (low > 0),
  close numeric NOT NULL CHECK (close > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (symbol, timeframe, open_time),
  CHECK (high >= low AND open BETWEEN low AND high AND close BETWEEN low AND high)
);
-- Pruning by age reads open_time across symbols; the primary key serves per-symbol windows.
CREATE INDEX market_news_bars_time_idx ON public.market_news_bars (open_time);

ALTER TABLE public.market_news_bars ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.market_news_bars FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.market_news_bars TO service_role;
GRANT SELECT ON public.market_news_bars TO authenticated;
CREATE POLICY market_news_bars_read_owner ON public.market_news_bars FOR SELECT TO authenticated USING ((SELECT private.current_app_user_is_owner()));
