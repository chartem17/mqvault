# MT5 з роботом календаря на сервері Oracle (без ПК)

Мета ([ADR 0029](../decisions/0029-macro-bot-and-server-mt5.md)): календар MT5 оновлюється цілодобово без ПК власника. На тому самому безкоштовному сервері, що й Telegram-бот (Oracle Always Free `VM.Standard.E2.1.Micro`, x86_64, 1 ГБ RAM, Ubuntu 24.04), працює MT5 під Wine без екрана і робот `tools/mt5/MQVault_CalendarSync.mq5`, який шле зміни календаря на `/api/economic-calendar/sync` (ADR 0015, код робота не змінюється).

Сервер x86_64 — MT5 іде через Wine напряму, без емуляції. Пам'яті мало, тому спершу swap.

**Секрети не проходять через чат.** Пароль рахунку MT5 і `CALENDAR_SYNC_TOKEN` переносяться з ПК на сервер файлами (як `.env` бота), права `600`.

## 0. Рахунок для MT5
Календар MT5 однаковий на будь-якому рахунку. Найбезпечніше — **інвесторський (лише читання) пароль** будь-якого твого рахунку або окремий демо-рахунок (створити на ПК: Файл → Відкрити рахунок → MetaQuotes-Demo). Торгувати робот не може й не намагається, але інвесторський пароль робить це неможливим навіть у теорії.

## 1. Swap 2 ГБ (як root)
```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness=10' > /etc/sysctl.d/90-swap.conf && sysctl --system
```

## 2. Wine і віртуальний екран (як root)
```bash
dpkg --add-architecture i386
mkdir -pm755 /etc/apt/keyrings
wget -qO /etc/apt/keyrings/winehq-archive.key https://dl.winehq.org/wine-builds/winehq.key
wget -qNP /etc/apt/sources.list.d/ https://dl.winehq.org/wine-builds/ubuntu/dists/noble/winehq-noble.sources
apt update && apt install -y --install-recommends winehq-stable xvfb
useradd -m -s /bin/bash mt5   # окремий користувач без sudo
```

## 3. MT5 (як користувач `mt5`)
```bash
export WINEPREFIX=/home/mt5/.wine WINEARCH=win64 WINEDEBUG=-all
xvfb-run -a wineboot -u
wget -O /home/mt5/mt5setup.exe https://download.mql5.com/cdn/web/metaquotes.software.corp/mt5/mt5setup.exe
xvfb-run -a wine /home/mt5/mt5setup.exe /auto
```
MT5 встановиться в `$WINEPREFIX/drive_c/Program Files/MetaTrader 5`. Далі — портативний режим (`/portable`): дані поруч із програмою, `MQL5/…` всередині цієї теки.

## 4. Робот
- Скомпілювати `MQVault_CalendarSync.mq5` на ПК (MetaEditor → Compile) і скопіювати `MQVault_CalendarSync.ex5` у `…/MetaTrader 5/MQL5/Experts/`.
- Файл параметрів `…/MetaTrader 5/MQL5/Presets/mqvault.set` (права `600`):
```
InpUrl=https://mqvault.vercel.app/api/economic-calendar/sync
InpToken=<CALENDAR_SYNC_TOKEN — той самий, що у Vercel>
InpPollSeconds=10
```

## 5. Автозапуск MT5 з роботом
`…/MetaTrader 5/startup.ini` (права `600`):
```ini
[Common]
Login=<номер рахунку>
Password=<інвесторський пароль>
Server=<сервер брокера, напр. MetaQuotes-Demo>
NewsEnable=0
[Experts]
Enabled=1
AllowLiveTrading=0
AllowDllImport=0
WebRequest=1
WebRequestUrl=https://mqvault.vercel.app
[StartUp]
Expert=MQVault_CalendarSync
ExpertParameters=mqvault.set
Symbol=EURUSD
Period=H1
```

`/etc/systemd/system/mt5-calendar.service`:
```ini
[Unit]
Description=MT5 calendar sync for MQVault (Wine, headless)
After=network-online.target
Wants=network-online.target

[Service]
User=mt5
Environment=WINEPREFIX=/home/mt5/.wine WINEARCH=win64 WINEDEBUG=-all
WorkingDirectory=/home/mt5/.wine/drive_c/Program Files/MetaTrader 5
ExecStart=/usr/bin/xvfb-run -a -s "-screen 0 1024x768x16" /usr/bin/wine terminal64.exe /portable /config:startup.ini
Restart=always
RestartSec=30
# The bot must survive a memory squeeze: MT5 gives way first.
MemoryHigh=550M
MemoryMax=900M
OOMScoreAdjust=500
Nice=10
# A daily fresh start keeps Wine and MT5 memory in check.
RuntimeMaxSec=1d

[Install]
WantedBy=multi-user.target
```
```bash
systemctl daemon-reload && systemctl enable --now mt5-calendar
```

## 6. Перевірка
- `systemctl status mt5-calendar` — працює; `free -h` — бот і MT5 разом вміщаються (swap може бути зайнятий частково — це нормально).
- Лог робота: `…/MetaTrader 5/MQL5/Logs/<дата>.log` — рядки про відправку без помилок WebRequest.
- У БД: `select max(updated_at) from news_events where source = 'mt5';` — свіжий час; події на 14 днів уперед з'явились.
- Бот: `/week` показує тиждень з MQVault (після кроку з [macro-bot-feed.md](macro-bot-feed.md)).

## 7. Сила валют — другий робот (ADR 0030)
Той самий термінал, окремий робот `MQVault_MarketSync` ([currency-strength.md](../features/currency-strength.md)). Ендпоінт `/api/market/sync` працює на `mqvault.vercel.app` лише після злиття PR у `main` — до цього робот отримуватиме 404.

**Чому через профіль.** `[StartUp]` у `startup.ini` запускає лише одного робота. Тому обидва роботи (календар і сила валют) кладемо в профіль графіків, а `[StartUp]` прибираємо — термінал відкриває профіль сам. Профіль зручно зібрати в MT5 на ПК (з екраном) і скопіювати на сервер.

1. Міграція `20261203193530_market_feed.sql` — застосована 2026-12-03.
2. **Токен.** На сервері: `openssl rand -hex 32` → це `MARKET_SYNC_TOKEN` (не той, що в календаря). Vercel → проєкт → Settings → Environment Variables → `MARKET_SYNC_TOKEN` (Production) → Save → Redeploy. `MARKET_BROKER_ZONE` не задавати — для MetaQuotes-Demo підходить типовий `FX/NewYork+7`.
3. **Компіляція на ПК.** MetaEditor → відкрити `tools/mt5/MQVault_MarketSync.mq5` → Compile → `MQVault_MarketSync.ex5` (лежить у `MQL5/Experts/`; теку відкриває Файл → Відкрити каталог даних).
4. **Профіль на ПК.** У MT5 на ПК: закрити всі графіки → відкрити EURUSD H1 і причепити `MQVault_CalendarSync` (параметри як у `mqvault.set`) → відкрити ще один EURUSD H1 і причепити `MQVault_MarketSync` (InpToken = новий токен) → Файл → Профілі → Зберегти як `Server`. Одразу після цього перемкнути ПК на інший профіль, щоб ПК не слав дані паралельно з сервером.
5. **Копіювання на сервер** (`scp` з ПК, потім `chown -R mt5:mt5` і права `600` на файли з токенами):
   - `MQL5/Experts/MQVault_MarketSync.ex5` → `…/MetaTrader 5/MQL5/Experts/`
   - теку `MQL5/Profiles/Charts/Server/` → `…/MetaTrader 5/MQL5/Profiles/Charts/Server/`
   - На ПК видалити теку профілю `Server` (у ній токени).
6. **startup.ini.** Прибрати секцію `[StartUp]` (рядки `Expert=`, `ExpertParameters=`, `Symbol=`, `Period=`), лишити `[Common]` і `[Experts]`. У `mt5-calendar.service` до `ExecStart` додати `/profile:Server`: `… terminal64.exe /portable /config:startup.ini /profile:Server`. `WebRequestUrl=https://mqvault.vercel.app` уже покриває обидва ендпоінти. `systemctl daemon-reload && systemctl restart mt5-calendar`.
7. **Перевірка.**
   - Лог: `…/MetaTrader 5/MQL5/Logs/<дата>.log` — `MQVault market sync: backfill sent ~11000 candles` і `MQVault sync:` календаря; помилок WebRequest нема. Кожен робот має з'явитись **один раз** (якщо двічі — у профілі зайвий графік).
   - БД: `select timeframe, count(*), max(open_time) from market_bars group by 1;` (~8,5 тис. H1, ~2,4 тис. D1), `select max(quote_time) from market_quotes;` — свіжий у торговий час.
   - Сайт (увійшовши власником): `/api/market/strength?period=D` — оцінки пар.
   - Через добу: `free -h`, `systemctl status mt5-calendar`; бот не гальмує.
8. **Відкат.** Повернути `[StartUp]` з календарем і прибрати `/profile:Server` — сервер працює як раніше. Запасний варіант: `MQVault_MarketSync` на ПК (той самий токен і адреса).

## Якщо не вийде
Нічого не ламається: робот MT5 лишається на ПК (як було), бот бере календар із Forex Factory. Імовірні причини — нестача пам'яті (тоді `free -h` і `journalctl -u mt5-calendar`) або вимога брокера до нової версії терміналу (оновлюється сам при старті).
