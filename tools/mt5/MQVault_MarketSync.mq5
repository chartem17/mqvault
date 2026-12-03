//+------------------------------------------------------------------+
//| MQVault_MarketSync.mq5                                           |
//| Expert Advisor: feeds the currency strength indicator (ADR 0030).|
//| Every InpPollSeconds sends the quotes that changed (28 pairs +   |
//| XAUUSD) and, when a candle opens, the last two H1/D1 candles of  |
//| the USD legs. On start it backfills the candle history.          |
//| No trading functions.                                            |
//| Network: WebRequest to InpUrl only (add it in Tools > Options >  |
//| Expert Advisors > Allow WebRequest for listed URL).              |
//| See docs/features/currency-strength.md                           |
//+------------------------------------------------------------------+
#property copyright "Trade Vault"
#property version   "1.00"
#property description "Sends quotes and candles for the currency strength indicator to MQVault. No trading."

input string InpUrl         = "https://mqvault.vercel.app/api/market/sync"; // Sync endpoint
input string InpToken       = "";                                 // MARKET_SYNC_TOKEN (same as in Vercel)
input string InpSymbols     = "EURUSD,GBPUSD,AUDUSD,NZDUSD,USDCAD,USDCHF,USDJPY,EURGBP,EURAUD,EURNZD,EURCAD,EURCHF,EURJPY,GBPAUD,GBPNZD,GBPCAD,GBPCHF,GBPJPY,AUDNZD,AUDCAD,AUDCHF,AUDJPY,NZDCAD,NZDCHF,NZDJPY,CADCHF,CADJPY,CHFJPY,XAUUSD"; // Quote symbols (no suffix)
input string InpSuffix      = "";                                 // Broker symbol suffix, e.g. ".m" (sent without it)
input int    InpPollSeconds = 10;                                 // Send changed quotes every N seconds (min 10)
input int    InpH1Days      = 70;                                 // Backfill: days of H1 candles
input int    InpD1Days      = 420;                                // Backfill: days of D1 candles
input int    InpBatchBars   = 1500;                               // Candles per request during backfill

// The USD legs every cross is built from (fixed: the server only accepts candles of these).
string LEGS[8] = {"EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDCAD", "USDCHF", "USDJPY", "XAUUSD"};
ENUM_TIMEFRAMES TFS[2] = {PERIOD_H1, PERIOD_D1};
string TF_NAMES[2] = {"H1", "D1"};

string   g_symbols[];
long     g_lastTickMsc[];       // per quote symbol: last tick sent
datetime g_lastBarOpen[16];     // per leg × timeframe: open time of the newest candle sent
bool     g_backfillDone = false;
int      g_backfillTries = 0;
datetime g_lastOk       = 0;
long     g_quotesSent   = 0;
long     g_barsSent     = 0;
string   g_status       = "starting";

//--- helpers ---------------------------------------------------------
string JsonStr(const string s)
  {
   string r = s;
   StringReplace(r, "\\", "\\\\");
   StringReplace(r, "\"", "\\\"");
   return "\"" + r + "\"";
  }

string TimeIso(const datetime t)
  {
   MqlDateTime d;
   TimeToStruct(t, d);
   return StringFormat("%04d-%02d-%02d %02d:%02d:%02d", d.year, d.mon, d.day, d.hour, d.min, d.sec);
  }

// The server checks this against the broker zone and converts every time to UTC with it.
int OffsetMinutes()
  {
   int offsetSec = (int)(TimeTradeServer() - TimeGMT());
   return (int)MathRound(offsetSec / 900.0) * 15;
  }

string Broker(const string symbol) { return symbol + InpSuffix; }

string Price(const string symbol, const double value)
  {
   int digits = (int)SymbolInfoInteger(Broker(symbol), SYMBOL_DIGITS);
   return DoubleToString(value, digits > 0 ? digits : 5);
  }

string BarJson(const string symbol, const string tf, const MqlRates &r)
  {
   return "{\"symbol\":" + JsonStr(symbol) + ",\"tf\":" + JsonStr(tf) + ",\"time\":" + JsonStr(TimeIso(r.time)) +
          ",\"open\":" + Price(symbol, r.open) + ",\"high\":" + Price(symbol, r.high) +
          ",\"low\":" + Price(symbol, r.low) + ",\"close\":" + Price(symbol, r.close) + "}";
  }

void Push(string &items[], const string item)
  {
   int n = ArraySize(items);
   ArrayResize(items, n + 1);
   items[n] = item;
  }

string Join(const string &items[], const int from, const int count)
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

bool Post(const string quotesJson, const string barsJson)
  {
   string body = "{\"offset_min\":" + IntegerToString(OffsetMinutes()) + ",\"quotes\":[" + quotesJson + "],\"bars\":[" + barsJson + "]}";
   char data[];
   int len = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(len > 0)
      ArrayResize(data, len - 1);   // drop the terminating zero
   char   result[];
   string resultHeaders;
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + InpToken + "\r\n";

   ResetLastError();
   int code = WebRequest("POST", InpUrl, headers, 30000, data, result, resultHeaders);
   if(code == -1)
     {
      int err = GetLastError();
      if(err == 4014)
         g_status = "add the URL in Tools > Options > Expert Advisors > Allow WebRequest: " + InpUrl;
      else
         g_status = "WebRequest error " + IntegerToString(err);
      return false;
     }
   string response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(code != 200)
     {
      g_status = "HTTP " + IntegerToString(code) + ": " + StringSubstr(response, 0, 160);
      return false;
     }
   g_status = StringSubstr(response, 0, 160);
   g_lastOk = TimeLocal();
   return true;
  }

//--- backfill --------------------------------------------------------
// Sends InpH1Days of H1 and InpD1Days of D1 candles of every leg. Returns false to retry on the next timer
// (the terminal may still be downloading history; after a few tries whatever is there is sent).
bool Backfill()
  {
   g_backfillTries++;
   string bars[];
   for(int l = 0; l < ArraySize(LEGS); l++)
      for(int t = 0; t < 2; t++)
        {
         string sym = Broker(LEGS[l]);
         int days = t == 0 ? InpH1Days : InpD1Days;
         datetime to = TimeTradeServer();
         datetime from = to - (datetime)days * 86400;
         MqlRates rates[];
         ResetLastError();
         int n = CopyRates(sym, TFS[t], from, to, rates);
         bool synced = (bool)SeriesInfoInteger(sym, TFS[t], SERIES_SYNCHRONIZED);
         if((n <= 0 || !synced) && g_backfillTries < 6)
           {
            g_status = StringFormat("waiting for %s %s history (error %d), retrying", sym, TF_NAMES[t], GetLastError());
            return false;
           }
         for(int i = 0; i < n; i++)
            Push(bars, BarJson(LEGS[l], TF_NAMES[t], rates[i]));
         if(n > 0)
            g_lastBarOpen[l * 2 + t] = rates[n - 1].time;
        }
   int total = ArraySize(bars);
   int batch = InpBatchBars < 100 ? 100 : (InpBatchBars > 4000 ? 4000 : InpBatchBars);
   for(int from = 0; from < total; from += batch)
     {
      int count = MathMin(batch, total - from);
      if(!Post("", Join(bars, from, count)))
        {
         PrintFormat("MQVault market sync: backfill failed (%s)", g_status);
         return false;
        }
      g_barsSent += count;
     }
   PrintFormat("MQVault market sync: backfill sent %d candles (%s)", total, g_status);
   return true;
  }

//--- live ------------------------------------------------------------
void SendChanges()
  {
   string quotes[];
   long   tickMsc[];
   ArrayResize(tickMsc, ArraySize(g_symbols));
   for(int i = 0; i < ArraySize(g_symbols); i++)
     {
      tickMsc[i] = g_lastTickMsc[i];
      MqlTick tick;
      if(!SymbolInfoTick(Broker(g_symbols[i]), tick) || tick.bid <= 0 || tick.ask <= 0)
         continue;
      if(tick.time_msc <= g_lastTickMsc[i])
         continue;
      tickMsc[i] = tick.time_msc;
      Push(quotes, "{\"symbol\":" + JsonStr(g_symbols[i]) + ",\"bid\":" + Price(g_symbols[i], tick.bid) +
           ",\"ask\":" + Price(g_symbols[i], tick.ask) + ",\"time\":" + JsonStr(TimeIso(tick.time)) + "}");
     }

   // A new candle on a leg: send it (its open is the period open) and the one before it (final close).
   string bars[];
   datetime opens[16];
   for(int l = 0; l < ArraySize(LEGS); l++)
      for(int t = 0; t < 2; t++)
        {
         int k = l * 2 + t;
         opens[k] = g_lastBarOpen[k];
         MqlRates rates[];
         if(CopyRates(Broker(LEGS[l]), TFS[t], 0, 2, rates) != 2)
            continue;
         if(rates[1].time == g_lastBarOpen[k])
            continue;
         Push(bars, BarJson(LEGS[l], TF_NAMES[t], rates[0]));
         Push(bars, BarJson(LEGS[l], TF_NAMES[t], rates[1]));
         opens[k] = rates[1].time;
        }

   if(ArraySize(quotes) == 0 && ArraySize(bars) == 0)
      return;   // market closed: no request at all
   // Commit only after the server accepted: a failed send is repeated on the next timer.
   if(!Post(Join(quotes, 0, ArraySize(quotes)), Join(bars, 0, ArraySize(bars))))
     {
      PrintFormat("MQVault market sync: send failed (%s)", g_status);
      return;
     }
   for(int i = 0; i < ArraySize(g_symbols); i++)
      g_lastTickMsc[i] = tickMsc[i];
   for(int k = 0; k < 16; k++)
      g_lastBarOpen[k] = opens[k];
   g_quotesSent += ArraySize(quotes);
   g_barsSent += ArraySize(bars);
  }

void ShowStatus()
  {
   string last = g_lastOk == 0 ? "never" : TimeToString(g_lastOk, TIME_DATE | TIME_SECONDS);
   Comment(StringFormat("MQVault market sync\nLast OK: %s · quotes sent: %I64d · candles sent: %I64d\n%s", last, g_quotesSent, g_barsSent, g_status));
  }

//--- events ----------------------------------------------------------
int OnInit()
  {
   if(StringLen(InpToken) < 32)
     {
      Alert("MQVault market sync: set InpToken (MARKET_SYNC_TOKEN, at least 32 characters).");
      return INIT_PARAMETERS_INCORRECT;
     }
   if(StringFind(InpUrl, "https://") != 0)
     {
      Alert("MQVault market sync: InpUrl must start with https://");
      return INIT_PARAMETERS_INCORRECT;
     }
   string parts[];
   int n = StringSplit(InpSymbols, ',', parts);
   ArrayResize(g_symbols, 0);
   for(int i = 0; i < n; i++)
     {
      string sym = parts[i];
      StringTrimLeft(sym);
      StringTrimRight(sym);
      StringToUpper(sym);
      if(sym == "")
         continue;
      if(!SymbolSelect(Broker(sym), true))
        {
         PrintFormat("MQVault market sync: symbol %s not found on this server, skipped", Broker(sym));
         continue;
        }
      Push(g_symbols, sym);
     }
   for(int l = 0; l < ArraySize(LEGS); l++)
      if(!SymbolSelect(Broker(LEGS[l]), true))
        {
         Alert("MQVault market sync: leg symbol " + Broker(LEGS[l]) + " is missing; the indicator needs all 8 legs.");
         return INIT_FAILED;
        }
   ArrayResize(g_lastTickMsc, ArraySize(g_symbols));
   ArrayInitialize(g_lastTickMsc, 0);
   ArrayInitialize(g_lastBarOpen, 0);

   // The first timer (in 5 s) does the backfill, so attaching the EA never blocks the terminal.
   EventSetTimer(5);
   ShowStatus();
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
  }

void OnTimer()
  {
   if(!g_backfillDone)
     {
      g_backfillDone = Backfill();
      if(g_backfillDone)
         EventSetTimer(InpPollSeconds < 10 ? 10 : InpPollSeconds);
      ShowStatus();
      return;
     }
   SendChanges();
   ShowStatus();
  }

void OnTick() {}
//+------------------------------------------------------------------+
