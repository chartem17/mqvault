//+------------------------------------------------------------------+
//| MQVault_MarketSync.mq5                                           |
//| Expert Advisor: feeds the currency strength indicator (ADR 0030).|
//| Standalone version (e.g. on a PC). On the server the calendar    |
//| and the market feed run together in MQVault_ServerSync.mq5.      |
//| Every InpPollSeconds sends the quotes that changed (28 pairs +   |
//| XAUUSD) and, when a candle opens, the last two H1/D1 candles of  |
//| the USD legs. On start it backfills the candle history.          |
//| No trading functions.                                            |
//| Network: WebRequest to InpUrl only (add it in Tools > Options >  |
//| Expert Advisors > Allow WebRequest for listed URL).              |
//| See docs/features/currency-strength.md                           |
//+------------------------------------------------------------------+
#property copyright "Trade Vault"
#property version   "1.10"
#property description "Sends quotes and candles for the currency strength indicator to MQVault. No trading."

#include "MQVault_MarketCore.mqh"

input string InpUrl         = "https://mqvault.vercel.app/api/market/sync"; // Sync endpoint
input string InpToken       = "";                                 // MARKET_SYNC_TOKEN (same as in Vercel)
input string InpSymbols     = MKT_DEFAULT_SYMBOLS;                // Quote symbols (no suffix)
input string InpSuffix      = "";                                 // Broker symbol suffix, e.g. ".m" (sent without it)
input int    InpPollSeconds = 10;                                 // Send changed quotes every N seconds (min 10)
input int    InpH1Days      = 70;                                 // Backfill: days of H1 candles
input int    InpD1Days      = 420;                                // Backfill: days of D1 candles
input int    InpBatchBars   = 1500;                               // Candles per request during backfill
input string InpNewsSymbols      = MKT_NEWS_DEFAULT_SYMBOLS;         // News windows (ADR 0032): canonical symbols, empty = off
input string InpNewsSymbolMap    = MKT_NEWS_DEFAULT_MAP;             // Canonical=server name where they differ
input int    InpNewsBackfillDays = 90;                               // First start: days of windows to backfill
input int    InpNewsMaxGrowthMB  = 100;                              // Pause while terminal memory grew more than this

int OnInit()
  {
   string problem = MktInit(InpUrl, InpToken, InpSymbols, InpSuffix, InpPollSeconds, InpH1Days, InpD1Days, InpBatchBars);
   if(problem != "")
     {
      Alert("MQVault market sync: " + problem);
      return INIT_PARAMETERS_INCORRECT;
     }
   if(InpNewsSymbols != "")
     {
      string newsProblem = MktNewsInit(InpNewsSymbols, InpNewsSymbolMap, InpNewsBackfillDays, InpNewsMaxGrowthMB);
      if(newsProblem != "")
         Print("MQVault news windows disabled: " + newsProblem);
     }
   // The first timer (in 5 s) does the backfill, so attaching the EA never blocks the terminal.
   EventSetTimer(5);
   Comment("MQVault market sync\n" + MktStatusLine());
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
  }

void OnTimer()
  {
   MktTimer();
   Comment("MQVault market sync\n" + MktStatusLine() + "\n" + MktNewsStatusLine());
  }

void OnTick() {}
//+------------------------------------------------------------------+
