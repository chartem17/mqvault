//+------------------------------------------------------------------+
//| MQVault_MarketCore.mqh                                           |
//| Market feed for the currency strength indicator (ADR 0030),      |
//| shared by MQVault_MarketSync.mq5 (standalone, e.g. on a PC) and  |
//| MQVault_ServerSync.mq5 (calendar + market in one EA, server).    |
//| Every name is prefixed Mkt so it never clashes with the calendar.|
//| No trading functions.                                            |
//+------------------------------------------------------------------+

// Quote symbols: the 28 pairs + gold, broker names without a suffix.
#define MKT_DEFAULT_SYMBOLS "EURUSD,GBPUSD,AUDUSD,NZDUSD,USDCAD,USDCHF,USDJPY,EURGBP,EURAUD,EURNZD,EURCAD,EURCHF,EURJPY,GBPAUD,GBPNZD,GBPCAD,GBPCHF,GBPJPY,AUDNZD,AUDCAD,AUDCHF,AUDJPY,NZDCAD,NZDCHF,NZDJPY,CADCHF,CADJPY,CHFJPY,XAUUSD"

// The USD legs every cross is built from (fixed: the server only accepts candles of these).
string          MKT_LEGS[8]     = {"EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDCAD", "USDCHF", "USDJPY", "XAUUSD"};
ENUM_TIMEFRAMES MKT_TFS[2]      = {PERIOD_H1, PERIOD_D1};
string          MKT_TF_NAMES[2] = {"H1", "D1"};

string   g_mktUrl        = "";
string   g_mktToken      = "";
string   g_mktSuffix     = "";
int      g_mktH1Days     = 70;
int      g_mktD1Days     = 420;
int      g_mktBatch      = 1500;
int      g_mktPollSec    = 10;
string   g_mktSymbols[];
long     g_mktLastTickMsc[];     // per quote symbol: last tick sent
datetime g_mktLastBarOpen[16];   // per leg × timeframe: open time of the newest candle sent
bool     g_mktBackfillDone = false;
int      g_mktBackfillTries = 0;
datetime g_mktNextRun    = 0;
datetime g_mktLastOk     = 0;
long     g_mktQuotesSent = 0;
long     g_mktBarsSent   = 0;
string   g_mktStatus     = "starting";

string MktJsonStr(const string s)
  {
   string r = s;
   StringReplace(r, "\\", "\\\\");
   StringReplace(r, "\"", "\\\"");
   return "\"" + r + "\"";
  }

string MktTimeIso(const datetime t)
  {
   MqlDateTime d;
   TimeToStruct(t, d);
   return StringFormat("%04d-%02d-%02d %02d:%02d:%02d", d.year, d.mon, d.day, d.hour, d.min, d.sec);
  }

// The server checks this against the broker zone and converts every time to UTC with it.
int MktOffsetMinutes()
  {
   int offsetSec = (int)(TimeTradeServer() - TimeGMT());
   return (int)MathRound(offsetSec / 900.0) * 15;
  }

string MktBroker(const string symbol) { return symbol + g_mktSuffix; }

string MktPrice(const string symbol, const double value)
  {
   int digits = (int)SymbolInfoInteger(MktBroker(symbol), SYMBOL_DIGITS);
   return DoubleToString(value, digits > 0 ? digits : 5);
  }

string MktBarJson(const string symbol, const string tf, const MqlRates &r)
  {
   return "{\"symbol\":" + MktJsonStr(symbol) + ",\"tf\":" + MktJsonStr(tf) + ",\"time\":" + MktJsonStr(MktTimeIso(r.time)) +
          ",\"open\":" + MktPrice(symbol, r.open) + ",\"high\":" + MktPrice(symbol, r.high) +
          ",\"low\":" + MktPrice(symbol, r.low) + ",\"close\":" + MktPrice(symbol, r.close) + "}";
  }

void MktPush(string &items[], const string item)
  {
   int n = ArraySize(items);
   ArrayResize(items, n + 1);
   items[n] = item;
  }

string MktJoin(const string &items[], const int from, const int count)
  {
   string out = "";
   for(int i = from; i < from + count; i++)
     {
      if(i > from)
         out += ",";
      out += items[i];
     }
   return out;
  }

bool MktPost(const string quotesJson, const string barsJson)
  {
   string body = "{\"offset_min\":" + IntegerToString(MktOffsetMinutes()) + ",\"quotes\":[" + quotesJson + "],\"bars\":[" + barsJson + "]}";
   char data[];
   int len = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(len > 0)
      ArrayResize(data, len - 1);   // drop the terminating zero
   char   result[];
   string resultHeaders;
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + g_mktToken + "\r\n";

   ResetLastError();
   int code = WebRequest("POST", g_mktUrl, headers, 30000, data, result, resultHeaders);
   if(code == -1)
     {
      int err = GetLastError();
      if(err == 4014)
         g_mktStatus = "add the URL in Tools > Options > Expert Advisors > Allow WebRequest: " + g_mktUrl;
      else
         g_mktStatus = "WebRequest error " + IntegerToString(err);
      return false;
     }
   string response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(code != 200)
     {
      g_mktStatus = "HTTP " + IntegerToString(code) + ": " + StringSubstr(response, 0, 160);
      return false;
     }
   g_mktStatus = StringSubstr(response, 0, 160);
   g_mktLastOk = TimeLocal();
   return true;
  }

// Sends H1/D1 history of every leg. Returns false to retry later (the terminal may still be downloading
// history; after a few tries whatever is there is sent).
bool MktBackfill()
  {
   g_mktBackfillTries++;
   string bars[];
   for(int l = 0; l < ArraySize(MKT_LEGS); l++)
      for(int t = 0; t < 2; t++)
        {
         string sym = MktBroker(MKT_LEGS[l]);
         int days = t == 0 ? g_mktH1Days : g_mktD1Days;
         datetime to = TimeTradeServer();
         datetime from = to - (datetime)days * 86400;
         MqlRates rates[];
         ResetLastError();
         int n = CopyRates(sym, MKT_TFS[t], from, to, rates);
         bool synced = (bool)SeriesInfoInteger(sym, MKT_TFS[t], SERIES_SYNCHRONIZED);
         if((n <= 0 || !synced) && g_mktBackfillTries < 6)
           {
            g_mktStatus = StringFormat("waiting for %s %s history (error %d), retrying", sym, MKT_TF_NAMES[t], GetLastError());
            return false;
           }
         for(int i = 0; i < n; i++)
            MktPush(bars, MktBarJson(MKT_LEGS[l], MKT_TF_NAMES[t], rates[i]));
         if(n > 0)
            g_mktLastBarOpen[l * 2 + t] = rates[n - 1].time;
        }
   int total = ArraySize(bars);
   int batch = g_mktBatch < 100 ? 100 : (g_mktBatch > 4000 ? 4000 : g_mktBatch);
   for(int from = 0; from < total; from += batch)
     {
      int count = MathMin(batch, total - from);
      if(!MktPost("", MktJoin(bars, from, count)))
        {
         PrintFormat("MQVault market sync: backfill failed (%s)", g_mktStatus);
         return false;
        }
      g_mktBarsSent += count;
     }
   PrintFormat("MQVault market sync: backfill sent %d candles (%s)", total, g_mktStatus);
   return true;
  }

// Quotes that changed since the last send and, when a candle opens on a leg, the new candle (its open is the
// period open) and the one before it (final close).
void MktSendChanges()
  {
   string quotes[];
   long   tickMsc[];
   ArrayResize(tickMsc, ArraySize(g_mktSymbols));
   for(int i = 0; i < ArraySize(g_mktSymbols); i++)
     {
      tickMsc[i] = g_mktLastTickMsc[i];
      MqlTick tick;
      if(!SymbolInfoTick(MktBroker(g_mktSymbols[i]), tick) || tick.bid <= 0 || tick.ask <= 0)
         continue;
      if(tick.time_msc <= g_mktLastTickMsc[i])
         continue;
      tickMsc[i] = tick.time_msc;
      MktPush(quotes, "{\"symbol\":" + MktJsonStr(g_mktSymbols[i]) + ",\"bid\":" + MktPrice(g_mktSymbols[i], tick.bid) +
              ",\"ask\":" + MktPrice(g_mktSymbols[i], tick.ask) + ",\"time\":" + MktJsonStr(MktTimeIso(tick.time)) + "}");
     }

   string bars[];
   datetime opens[16];
   for(int l = 0; l < ArraySize(MKT_LEGS); l++)
      for(int t = 0; t < 2; t++)
        {
         int k = l * 2 + t;
         opens[k] = g_mktLastBarOpen[k];
         MqlRates rates[];
         if(CopyRates(MktBroker(MKT_LEGS[l]), MKT_TFS[t], 0, 2, rates) != 2)
            continue;
         if(rates[1].time == g_mktLastBarOpen[k])
            continue;
         MktPush(bars, MktBarJson(MKT_LEGS[l], MKT_TF_NAMES[t], rates[0]));
         MktPush(bars, MktBarJson(MKT_LEGS[l], MKT_TF_NAMES[t], rates[1]));
         opens[k] = rates[1].time;
        }

   if(ArraySize(quotes) == 0 && ArraySize(bars) == 0)
      return;   // market closed: no request at all
   // Commit only after the server accepted: a failed send is repeated on the next run.
   if(!MktPost(MktJoin(quotes, 0, ArraySize(quotes)), MktJoin(bars, 0, ArraySize(bars))))
     {
      PrintFormat("MQVault market sync: send failed (%s)", g_mktStatus);
      return;
     }
   for(int i = 0; i < ArraySize(g_mktSymbols); i++)
      g_mktLastTickMsc[i] = tickMsc[i];
   for(int k = 0; k < 16; k++)
      g_mktLastBarOpen[k] = opens[k];
   g_mktQuotesSent += ArraySize(quotes);
   g_mktBarsSent += ArraySize(bars);
  }

string MktStatusLine()
  {
   string last = g_mktLastOk == 0 ? "never" : TimeToString(g_mktLastOk, TIME_DATE | TIME_SECONDS);
   return StringFormat("Market: last OK %s · quotes %I64d · candles %I64d\n%s", last, g_mktQuotesSent, g_mktBarsSent, g_mktStatus);
  }

// Returns "" when ready, otherwise the reason the market feed cannot start.
string MktInit(const string url, const string token, const string symbols, const string suffix,
               const int pollSeconds, const int h1Days, const int d1Days, const int batchBars)
  {
   if(StringLen(token) < 32)
      return "set the market token (MARKET_SYNC_TOKEN, at least 32 characters)";
   if(StringFind(url, "https://") != 0)
      return "the market URL must start with https://";
   g_mktUrl = url;
   g_mktToken = token;
   g_mktSuffix = suffix;
   g_mktPollSec = pollSeconds < 10 ? 10 : pollSeconds;
   g_mktH1Days = h1Days;
   g_mktD1Days = d1Days;
   g_mktBatch = batchBars;
   for(int l = 0; l < ArraySize(MKT_LEGS); l++)
      if(!SymbolSelect(MktBroker(MKT_LEGS[l]), true))
         return "leg symbol " + MktBroker(MKT_LEGS[l]) + " is missing; the indicator needs all 8 legs";
   string parts[];
   int n = StringSplit(symbols, ',', parts);
   ArrayResize(g_mktSymbols, 0);
   for(int i = 0; i < n; i++)
     {
      string sym = parts[i];
      StringTrimLeft(sym);
      StringTrimRight(sym);
      StringToUpper(sym);
      if(sym == "")
         continue;
      if(!SymbolSelect(MktBroker(sym), true))
        {
         PrintFormat("MQVault market sync: symbol %s not found on this server, skipped", MktBroker(sym));
         continue;
        }
      MktPush(g_mktSymbols, sym);
     }
   ArrayResize(g_mktLastTickMsc, ArraySize(g_mktSymbols));
   for(int i = 0; i < ArraySize(g_mktLastTickMsc); i++)
      g_mktLastTickMsc[i] = 0;
   for(int k = 0; k < 16; k++)
      g_mktLastBarOpen[k] = 0;
   g_mktBackfillDone = false;
   g_mktBackfillTries = 0;
   g_mktNextRun = 0;
   return "";
  }

// Call from OnTimer (any period ≤ 10 s): backfill first, then changes every g_mktPollSec seconds.
void MktTimer()
  {
   datetime now = TimeLocal();
   if(now < g_mktNextRun)
      return;
   if(!g_mktBackfillDone)
     {
      g_mktBackfillDone = MktBackfill();
      g_mktNextRun = now + (g_mktBackfillDone ? g_mktPollSec : 5);
      return;
     }
   MktSendChanges();
   g_mktNextRun = now + g_mktPollSec;
  }

//+------------------------------------------------------------------+
