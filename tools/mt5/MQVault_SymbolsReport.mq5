//+------------------------------------------------------------------+
//| MQVault_SymbolsReport.mq5                                        |
//| Read-only script for MQ-31 (ADR 0032): lists the metals and      |
//| indices this MT5 server offers, their exact names and how far    |
//| back the server keeps their history, plus the terminal memory.   |
//| Run it on the PC terminal logged in to the same server as the    |
//| Oracle MT5 (MetaQuotes-Demo): drag it onto any chart.            |
//| Output: the Experts log and MQL5/Files/MQVault_symbols.txt.      |
//| No trading functions; it only selects symbols in Market Watch    |
//| and removes the ones it added.                                   |
//+------------------------------------------------------------------+
#property copyright "Trade Vault"
#property version   "1.00"
#property script_show_inputs

input string InpKeywords = "XAU,XAG,XPT,XPD,US30,WS30,DJ,US500,SPX,SP500,US100,NAS,NDX,USTEC,GER,DE30,DE40,DAX,UK100,FTSE,JP225,JPN,NIK,AUS200,EU50,STOXX,FRA40,ESP35,HK50,US2000"; // Name or path contains any of these
input string InpAlso     = "EURUSD,GBPUSD,USDJPY";   // Always report these (history depth reference)

string g_out = "";

void Line(const string s)
  {
   Print(s);
   g_out += s + "\r\n";
  }

bool Wanted(const string name, const string path, const string &keys[])
  {
   string n = name, p = path;
   StringToUpper(n);
   StringToUpper(p);
   // Whole folders of indices and metals; keywords only against the name (a path like "Nasdaq\Stock\…" would
   // otherwise match "NAS" and list thousands of stocks).
   if(StringFind(p, "INDEX") == 0 || StringFind(p, "INDICES") == 0 || StringFind(p, "METALS") == 0)
      return true;
   if(StringFind(p, "STOCK") >= 0 || StringFind(p, "ETF") >= 0)
      return false;
   for(int i = 0; i < ArraySize(keys); i++)
      if(keys[i] != "" && StringFind(n, keys[i]) == 0)
         return true;
   return false;
  }

string Day(const long t) { return t > 0 ? TimeToString((datetime)t, TIME_DATE) : "?"; }

void Report(const string sym)
  {
   bool wasSelected = (bool)SymbolInfoInteger(sym, SYMBOL_SELECT);
   if(!wasSelected)
      SymbolSelect(sym, true);
   // The server's first date per timeframe; 0 until the terminal has asked the server, so ask twice.
   long m1 = SeriesInfoInteger(sym, PERIOD_M1, SERIES_SERVER_FIRSTDATE);
   long m5 = SeriesInfoInteger(sym, PERIOD_M5, SERIES_SERVER_FIRSTDATE);
   if(m1 == 0 || m5 == 0)
     {
      Sleep(1500);
      m1 = SeriesInfoInteger(sym, PERIOD_M1, SERIES_SERVER_FIRSTDATE);
      m5 = SeriesInfoInteger(sym, PERIOD_M5, SERIES_SERVER_FIRSTDATE);
     }
   Line(StringFormat("%-12s | %-40s | %-28s | digits %d | M1 from %s | M5 from %s | trade mode %d",
                     sym, SymbolInfoString(sym, SYMBOL_PATH), SymbolInfoString(sym, SYMBOL_DESCRIPTION),
                     (int)SymbolInfoInteger(sym, SYMBOL_DIGITS), Day(m1), Day(m5),
                     (int)SymbolInfoInteger(sym, SYMBOL_TRADE_MODE)));
   if(!wasSelected)
      SymbolSelect(sym, false);
  }

void OnStart()
  {
   string keys[];
   int k = StringSplit(InpKeywords, ',', keys);
   for(int i = 0; i < k; i++)
     {
      StringTrimLeft(keys[i]);
      StringTrimRight(keys[i]);
      StringToUpper(keys[i]);
     }
   Line(StringFormat("MQVault symbols report · server %s · company %s · build %d",
                     AccountInfoString(ACCOUNT_SERVER), AccountInfoString(ACCOUNT_COMPANY), (int)TerminalInfoInteger(TERMINAL_BUILD)));
   Line(StringFormat("terminal memory used %d MB · available %d MB · physical %d MB · max bars %d",
                     (int)TerminalInfoInteger(TERMINAL_MEMORY_USED), (int)TerminalInfoInteger(TERMINAL_MEMORY_AVAILABLE),
                     (int)TerminalInfoInteger(TERMINAL_MEMORY_PHYSICAL), (int)TerminalInfoInteger(TERMINAL_MAXBARS)));

   string also[];
   int a = StringSplit(InpAlso, ',', also);
   for(int i = 0; i < a; i++)
     {
      StringTrimLeft(also[i]);
      StringTrimRight(also[i]);
      if(also[i] != "")
         Report(also[i]);
     }

   int total = SymbolsTotal(false);
   int found = 0;
   for(int i = 0; i < total; i++)
     {
      string sym = SymbolName(i, false);
      if(!Wanted(sym, SymbolInfoString(sym, SYMBOL_PATH), keys))
         continue;
      Report(sym);
      found++;
     }
   Line(StringFormat("%d matching symbols of %d on this server", found, total));

   int h = FileOpen("MQVault_symbols.txt", FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(h != INVALID_HANDLE)
     {
      FileWriteString(h, g_out);
      FileClose(h);
      Print("Saved to MQL5/Files/MQVault_symbols.txt");
     }
  }
//+------------------------------------------------------------------+
