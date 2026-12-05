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

bool MktPost(const string quotesJson, const string barsJson, const string windowJson = "")
  {
   string body = "{\"offset_min\":" + IntegerToString(MktOffsetMinutes()) + ",\"quotes\":[" + quotesJson + "],\"bars\":[" + barsJson + "]";
   if(windowJson != "")
      body += ",\"window_bars\":[" + windowJson + "]";
   body += "}";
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
   // Right after a restart the server clock (and so offset_min) is not known yet: the server would refuse with 409.
   if(!TerminalInfoInteger(TERMINAL_CONNECTED))
     {
      g_mktStatus = "waiting for the broker connection";
      g_mktNextRun = now + 5;
      return;
     }
   if(!g_mktBackfillDone)
     {
      g_mktBackfillDone = MktBackfill();
      g_mktNextRun = now + (g_mktBackfillDone ? g_mktPollSec : 5);
      return;
     }
   MktSendChanges();
   MktNewsTimer();
   g_mktNextRun = now + g_mktPollSec;
  }


//+------------------------------------------------------------------+
//| News windows (ADR 0032, MQ-31): M5 candles only around releases.  |
//| A red release gives ±120 min, a medium one ±30 min, for every     |
//| instrument moved by its currency; overlapping windows merge.      |
//| The EA walks a cursor through time one slice (≤ 1 day) a minute: |
//| backfill first, then live, sending only closed candles. The       |
//| cursor is kept in MQL5/Files so a restart does not resend.        |
//+------------------------------------------------------------------+
#define MKT_NEWS_DEFAULT_SYMBOLS "EURUSD,GBPUSD,AUDUSD,NZDUSD,USDCAD,USDCHF,USDJPY,XAUUSD,XAGUSD,US100,US30,US500,GER40,UK100,JP225"
#define MKT_NEWS_DEFAULT_MAP     "US100=USTEC,GER40=DE40,JP225=JPN225"
#define MKT_NEWS_CURSOR_FILE     "mqvault_news_cursor.txt"
string   MKT_NEWS_CCY[8] = {"USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD"};

bool     g_newsOn        = false;
string   g_newsSymbols[];     // canonical names (what the server stores)
string   g_newsBroker[];      // names on this MT5 server
string   g_newsCcy[];         // calendar currencies of each symbol, "USD,EUR"
datetime g_newsCursor    = 0; // server time: everything before is sent
int      g_newsMaxGrowMb = 100;   // pause while the terminal grew more than this since the first slice
int      g_newsBaseMb    = 0;     // TERMINAL_MEMORY_USED at the first slice (Wine reports more than the cgroup sees)
int      g_newsSliceSec  = 86400;
datetime g_newsNextRun   = 0;
long     g_newsBarsSent  = 0;
string   g_newsStatus    = "off";
int      g_newsTries     = 0;     // failed history reads of the current slice

// Calendar currencies of a canonical symbol (as src/lib/market/symbols.ts).
string MktNewsCurrencies(const string sym)
  {
   if(sym == "XAUUSD" || sym == "XAGUSD" || sym == "US100" || sym == "US30" || sym == "US500")
      return "USD";
   if(sym == "GER40")
      return "EUR";
   if(sym == "UK100")
      return "GBP";
   if(sym == "JP225")
      return "JPY";
   if(StringLen(sym) == 6)
      return StringSubstr(sym, 0, 3) + "," + StringSubstr(sym, 3, 3);
   return "";
  }

string MktNewsBrokerName(const string sym, const string map)
  {
   string pairs[];
   int n = StringSplit(map, ',', pairs);
   for(int i = 0; i < n; i++)
     {
      string kv[];
      if(StringSplit(pairs[i], '=', kv) != 2)
         continue;
      StringTrimLeft(kv[0]);
      StringTrimRight(kv[0]);
      StringTrimLeft(kv[1]);
      StringTrimRight(kv[1]);
      if(kv[0] == sym)
         return kv[1];
     }
   return sym + g_mktSuffix;
  }

void MktNewsSaveCursor()
  {
   int h = FileOpen(MKT_NEWS_CURSOR_FILE, FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(h == INVALID_HANDLE)
      return;
   FileWriteString(h, IntegerToString((long)g_newsCursor));
   FileClose(h);
  }

datetime MktNewsLoadCursor()
  {
   if(!FileIsExist(MKT_NEWS_CURSOR_FILE))
      return 0;
   int h = FileOpen(MKT_NEWS_CURSOR_FILE, FILE_READ | FILE_TXT | FILE_ANSI);
   if(h == INVALID_HANDLE)
      return 0;
   datetime t = (datetime)StringToInteger(FileReadString(h));
   FileClose(h);
   return t;
  }

// Call after MktInit. Returns "" when on; symbols the server does not offer are skipped with a log line.
string MktNewsInit(const string symbols, const string map, const int backfillDays, const int maxGrowthMb)
  {
   g_newsOn = false;
   g_newsMaxGrowMb = maxGrowthMb < 50 ? 50 : maxGrowthMb;
   g_newsBaseMb = 0;
   ArrayResize(g_newsSymbols, 0);
   ArrayResize(g_newsBroker, 0);
   ArrayResize(g_newsCcy, 0);
   string parts[];
   int n = StringSplit(symbols, ',', parts);
   for(int i = 0; i < n; i++)
     {
      string sym = parts[i];
      StringTrimLeft(sym);
      StringTrimRight(sym);
      StringToUpper(sym);
      string ccy = MktNewsCurrencies(sym);
      if(sym == "" || ccy == "")
         continue;
      string broker = MktNewsBrokerName(sym, map);
      if(!SymbolSelect(broker, true))
        {
         PrintFormat("MQVault news windows: %s (%s) not found on this server, skipped", sym, broker);
         continue;
        }
      int k = ArraySize(g_newsSymbols);
      ArrayResize(g_newsSymbols, k + 1);
      ArrayResize(g_newsBroker, k + 1);
      ArrayResize(g_newsCcy, k + 1);
      g_newsSymbols[k] = sym;
      g_newsBroker[k] = broker;
      g_newsCcy[k] = ccy;
     }
   if(ArraySize(g_newsSymbols) == 0)
      return "no news-window symbols on this server";
   datetime earliest = TimeTradeServer() - (datetime)MathMax(backfillDays, 1) * 86400;
   datetime saved = MktNewsLoadCursor();
   g_newsCursor = saved > earliest ? saved : earliest;
   g_newsCursor -= g_newsCursor % 300;
   g_newsNextRun = 0;
   g_newsOn = true;
   MktNewsSetStatus(StringFormat("%d symbols, from %s", ArraySize(g_newsSymbols), TimeToString(g_newsCursor)));
   return "";
  }

// Adds [from, to) to the sorted, merged window list.
void MktNewsAddWindow(datetime &starts[], datetime &ends[], const datetime from, const datetime to)
  {
   int n = ArraySize(starts);
   ArrayResize(starts, n + 1);
   ArrayResize(ends, n + 1);
   starts[n] = from;
   ends[n] = to;
  }

void MktNewsMerge(datetime &starts[], datetime &ends[])
  {
   int n = ArraySize(starts);
   // insertion sort: a slice has a few dozen windows at most
   for(int i = 1; i < n; i++)
     {
      datetime s0 = starts[i], e0 = ends[i];
      int j = i - 1;
      while(j >= 0 && starts[j] > s0)
        {
         starts[j + 1] = starts[j];
         ends[j + 1] = ends[j];
         j--;
        }
      starts[j + 1] = s0;
      ends[j + 1] = e0;
     }
   int m = 0;
   for(int i = 0; i < n; i++)
     {
      if(m > 0 && starts[i] <= ends[m - 1])
        {
         if(ends[i] > ends[m - 1])
            ends[m - 1] = ends[i];
         continue;
        }
      starts[m] = starts[i];
      ends[m] = ends[i];
      m++;
     }
   ArrayResize(starts, m);
   ArrayResize(ends, m);
  }

// Windows of one currency's releases that touch [from, to).
void MktNewsCurrencyWindows(const string ccy, const datetime from, const datetime to, datetime &starts[], datetime &ends[])
  {
   MqlCalendarValue values[];
   if(CalendarValueHistory(values, from - 7200, to + 7200, NULL, ccy) <= 0)
      return;
   for(int i = 0; i < ArraySize(values); i++)
     {
      MqlCalendarEvent ev;
      if(!CalendarEventById(values[i].event_id, ev))
         continue;
      if(ev.type == CALENDAR_TYPE_HOLIDAY || ev.time_mode != CALENDAR_TIMEMODE_DATETIME)
         continue;
      int pad = ev.importance == CALENDAR_IMPORTANCE_HIGH ? 7200 : (ev.importance == CALENDAR_IMPORTANCE_MODERATE ? 1800 : 0);
      if(pad == 0)
         continue;
      datetime ws = values[i].time - pad, we = values[i].time + pad;
      if(we <= from || ws >= to)
         continue;
      MktNewsAddWindow(starts, ends, ws, we);
     }
  }

// One slice: closed M5 candles of every symbol inside its windows within [g_newsCursor, sliceEnd).
void MktNewsTimer()
  {
   if(!g_newsOn)
      return;
   datetime local = TimeLocal();
   if(local < g_newsNextRun)
      return;
   g_newsNextRun = local + 60;
   int usedMb = (int)TerminalInfoInteger(TERMINAL_MEMORY_USED);
   if(g_newsBaseMb == 0)
     {
      g_newsBaseMb = usedMb;
      Print(StringFormat("MQVault news windows: terminal memory at start %d MB, pause above %d MB",
                         g_newsBaseMb, g_newsBaseMb + g_newsMaxGrowMb));
     }
   if(usedMb > g_newsBaseMb + g_newsMaxGrowMb)
     {
      MktNewsSetStatus(StringFormat("paused: terminal uses %d MB > %d + %d MB", usedMb, g_newsBaseMb, g_newsMaxGrowMb));
      return;
     }
   datetime closedUntil = TimeTradeServer() - 300;
   closedUntil -= closedUntil % 300;
   if(closedUntil <= g_newsCursor)
      return;
   datetime sliceEnd = MathMin(g_newsCursor + g_newsSliceSec, closedUntil);

   // Windows per currency once, then per symbol from its currencies.
   string bars[];
   for(int k = 0; k < ArraySize(g_newsSymbols); k++)
     {
      datetime starts[], ends[];
      string ccys[];
      int c = StringSplit(g_newsCcy[k], ',', ccys);
      for(int j = 0; j < c; j++)
         MktNewsCurrencyWindows(ccys[j], g_newsCursor, sliceEnd, starts, ends);
      MktNewsMerge(starts, ends);
      for(int w = 0; w < ArraySize(starts); w++)
        {
         datetime from = MathMax(starts[w], g_newsCursor), to = MathMin(ends[w], sliceEnd);
         if(to <= from)
            continue;
         MqlRates rates[];
         int got = CopyRates(g_newsBroker[k], PERIOD_M5, from, to - 1, rates);
         if(got < 0)
           {
            // The terminal may still be downloading history; after a few minutes the slice goes without it.
            if(++g_newsTries < 5)
              {
               MktNewsSetStatus(StringFormat("waiting for %s M5 history (error %d)", g_newsBroker[k], GetLastError()));
               return;   // retry the same slice next minute
              }
            continue;
           }
         for(int r = 0; r < got; r++)
            if(rates[r].time >= from && rates[r].time + 300 <= to)
               MktPush(bars, "{\"symbol\":" + MktJsonStr(g_newsSymbols[k]) + ",\"tf\":\"M5\",\"time\":" + MktJsonStr(MktTimeIso(rates[r].time)) +
                       ",\"open\":" + MktNewsPrice(g_newsBroker[k], rates[r].open) + ",\"high\":" + MktNewsPrice(g_newsBroker[k], rates[r].high) +
                       ",\"low\":" + MktNewsPrice(g_newsBroker[k], rates[r].low) + ",\"close\":" + MktNewsPrice(g_newsBroker[k], rates[r].close) + "}");
        }
     }

   int total = ArraySize(bars);
   int batch = g_mktBatch < 100 ? 100 : (g_mktBatch > 4000 ? 4000 : g_mktBatch);
   for(int from = 0; from < total; from += batch)
     {
      int count = MathMin(batch, total - from);
      if(!MktPost("", "", MktJoin(bars, from, count)))
        {
         MktNewsSetStatus("send failed: " + g_mktStatus);
         PrintFormat("MQVault news windows: send failed (%s)", g_mktStatus);
         return;   // the cursor stays: the slice is resent (upsert)
        }
     }
   g_newsBarsSent += total;
   g_newsTries = 0;
   g_newsCursor = sliceEnd;
   MktNewsSaveCursor();
   g_newsStatus = StringFormat("sent to %s · %I64d candles", TimeToString(g_newsCursor), g_newsBarsSent);
   if(total > 0)
      PrintFormat("MQVault news windows: %d candles up to %s", total, TimeToString(g_newsCursor));
  }

string MktNewsPrice(const string broker, const double value)
  {
   int digits = (int)SymbolInfoInteger(broker, SYMBOL_DIGITS);
   return DoubleToString(value, digits > 0 ? digits : 5);
  }

string MktNewsStatusLine() { return "News windows: " + g_newsStatus; }

// Headless servers show no chart comment: every new kind of status (paused, waiting, send failed) also goes to the
// Experts log once; repeats of the same kind (e.g. the memory figure changing) stay quiet.
void MktNewsSetStatus(const string status)
  {
   bool newKind = StringSubstr(status, 0, 12) != StringSubstr(g_newsStatus, 0, 12);
   g_newsStatus = status;
   if(newKind)
      Print("MQVault news windows: " + status);
  }

//+------------------------------------------------------------------+
