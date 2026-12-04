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
[StartUp]
Expert=MQVault_CalendarSync
ExpertParameters=mqvault.set
Symbol=EURUSD
Period=H1
```

**Розділу `[Experts]` у `startup.ini` бути не повинно.** MT5 бере дозволені адреси WebRequest лише зі збереженого `Config/common.ini` (зашифрований): адресу `https://mqvault.vercel.app` додають один раз у вікні Tools → Options → Expert Advisors (сесія без `/config`), а копію файлу зберігають у `/home/mt5/common.ini.good`. `[Experts]` у `startup.ini` при кожному старті затирає цей список, і кожна відправка падає з «add the URL … Allow WebRequest» (так було з 2026-12-03 20:46 до 2026-12-04 19:45 UTC: календар без фактів, зокрема NFP 04.12, фід сили валют порожній, бот на Forex Factory). Перевірка й виправлення — `check-server-sync.sh` (з `FIX_WEBREQUEST=1` прибирає `[Experts]` і повертає збережений `common.ini`).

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
- Лог робота: `…/MetaTrader 5/MQL5/logs/<дата>.log` (на сервері тека з малої літери) — рядки про відправку без помилок WebRequest.
- У БД: `select max(updated_at) from news_events where source = 'mt5';` — свіжий час; події на 14 днів уперед з'явились.
- Бот: `/week` показує тиждень з MQVault (після кроку з [macro-bot-feed.md](macro-bot-feed.md)).

## 7. Сила валют — `MQVault_ServerSync` замість календарного робота (ADR 0030)
`[StartUp]` запускає лише одного робота, тому на сервері календар і фід сили валют працюють в одному: `tools/mt5/MQVault_ServerSync.mq5` (логіка й параметри календаря ті самі, що в `MQVault_CalendarSync`, тож `mqvault.set` лишається; фід — `MQVault_MarketCore.mqh`). Частини незалежні: якщо фід не стартує, календар працює. Ендпоінт `/api/market/sync` працює на `mqvault.vercel.app` лише після злиття PR у `main` — до того робот повторює спроби кожні 5 с і нічого не ламає.

1. Міграція `20261203193530_market_feed.sql` — застосована 2026-12-03.
2. `MARKET_SYNC_TOKEN` у Vercel (Production + Preview, sensitive) — додано 2026-12-03. Новий токен: `openssl rand -hex 32` → оновити у Vercel → повторити крок 3 з новим значенням.
3. **Встановлення одним рядком** (на сервері, з SSH): `curl -fsSL https://raw.githubusercontent.com/chartem17/mqvault/main/tools/mt5/install-server-sync.sh | sudo MARKET_SYNC_TOKEN=<токен> bash` (до злиття — з `MQVAULT_BRANCH=feat/currency-strength` після `sudo`). Скрипт `tools/mt5/install-server-sync.sh`: завантажує робота з GitHub, компілює MetaEditor-ом під Wine, додає `InpMarketToken` у `mqvault.set` (UTF-8 або UTF-16 — як було), міняє `Expert=` у `startup.ini`, перезапускає `mt5-calendar` і показує лог. Перед змінами робить копії `*.bak-<час>`, у кінці друкує команду відкату. Повторний запуск безпечний.
4. **Перевірка.**
   - Вивід скрипту: компіляція `0 errors`; у лозі `MQVault market sync: backfill sent ~11000 candles` (після злиття PR) і `MQVault sync:` календаря.
   - БД: `select timeframe, count(*), max(open_time) from market_bars group by 1;` (~8,5 тис. H1, ~2,4 тис. D1), `select max(quote_time) from market_quotes;` — свіжий у торговий час.
   - Сайт (увійшовши власником): `/api/market/strength?period=D` — оцінки пар.
   - Через добу: `free -h`, `systemctl status mt5-calendar`; бот не гальмує.
5. **Відкат** — команда з кінця виводу скрипту (повертає `startup.ini` і `mqvault.set`), або вручну `Expert=MQVault_CalendarSync` у `startup.ini`. Запасний варіант для фіду: `MQVault_MarketSync.mq5` (окремий робот) на ПК з тим самим токеном.

## 8. MT5 перезапускається по колу (LiveUpdate) — випадок 2026-12-03
**Ознаки:** `systemctl status mt5-calendar` — `activating (auto-restart)`, `NRestarts` росте; у лозі терміналу кожні ~35 с `LiveUpdate start …\liveupdate\terminal64.exe /update` → `Terminal exit with code 0`. MT5 знайшов нову збірку, запускає оновлювач і виходить; systemd вважає сервіс завершеним і вбиває оновлювач, а під Wine оновлювач і сам зависає. Календар і фід у цей час не працюють (2026-12-03 — з 10:18 до 21:22 UTC).

**Лікування** (скрипти в `tools/mt5/`, усі через `curl … | sudo bash`):
- `clear-liveupdate.sh` — переносить застрягле оновлення (`AppData/Roaming/MetaQuotes/Terminal/*/liveupdate`) у `*.stuck-<час>` і запускає сервіс. Цього вистачило.
- `guard-liveupdate.sh` — запобіжник: `ExecStartPre=/usr/local/bin/mt5-skip-liveupdate` (drop-in `skip-liveupdate.conf`) прибирає оновлення перед кожним стартом, тож MT5 лишається на встановленій збірці.
- Нова збірка — свідомо, офіційним установником: `reinstall-server-mt5.sh` (копія налаштувань у `/home/mt5/mt5-backup-<час>.tar.gz`).
- Діагностика без змін: `check-server-sync.sh`; `sudo journalctl -u mt5-calendar -n 40 --no-pager`.
- Скрипти не стосуються бота: зупиняють лише процеси користувача `mt5`.

## Якщо не вийде
Нічого не ламається: робот MT5 лишається на ПК (як було), бот бере календар із Forex Factory. Імовірні причини — нестача пам'яті (тоді `free -h` і `journalctl -u mt5-calendar`) або вимога брокера до нової версії терміналу (оновлюється сам при старті).
