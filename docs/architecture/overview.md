# Архітектура MQVault

Приватний торговий журнал і дашборд: облік угод по кількох рахунках (особисті й проп), аналітика, контроль торгової стратегії.

**Стек:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Supabase (Postgres) · Vercel.

## Шари і напрямок залежностей

```
 браузер ─►  src/app (сторінки)  ─►  src/components  ─►  src/hooks  ─►  /api/*  ─►  src/lib/supabase  ─►  Postgres
                                          │                  │              │
                                          └──────────────────┴──────────────┴──►  src/lib/<домен>  (чиста логіка)
```

| Шар | Де | Відповідальність |
|---|---|---|
| Маршрути | `src/app/` | Розділи робочого простору — група `(workspace)` зі спільним каркасом: `/home`, `/overview`, `/journal`, `/strategy-control`, `/market`, `/calendar`; `/` — стартова сторінка (Головна або розділ із «Стартової сторінки»). Старі `/?tab=…` middleware перенаправляє (308) на нову адресу (`lib/navigation/workspace-routes.ts`). Публічні: `/login`, `/signup`, `/forgot-password`, юридичні тексти (`/terms`, `/privacy`, `/cookies`, `/risk-disclosure`) і `/unavailable`; усі серверні ендпоінти в `src/app/api/` |
| Доступ | `src/proxy.ts` (колишній `middleware.ts`, перейменовано під Next.js 16), `src/lib/auth/` | Сесія Supabase Auth для всіх сторінок і API, крім сторінок входу й машинних ендпоінтів; `resolveUser()` визначає користувача в кожному маршруті (див. [ADR 0017](../decisions/0017-user-accounts-supabase-auth.md)); перенаправляє `DELETE /api/accounts` і `DELETE /api/journal/trades` на `/api/deletions`. Виняток — `TOKEN_PATHS` (`POST /api/economic-calendar/sync`, власний токен, [ADR 0015](../decisions/0015-calendar-sync-from-owner-mt5.md); `POST /api/market/sync`, [ADR 0030](../decisions/0030-currency-strength-indicator.md)) |
| UI | `src/components/` | Екрани-вкладки (`tabs/`), фічі (`overview/`, `accounts/`, `journal/`, `strategy-control/`, `home/`, `settings/`), каркас (`layout/`), контексти (`providers/`), спільні примітиви (`ui/`) |
| Стан і дані на клієнті | `src/hooks/` | `use-trades` (угоди й рахунки), `use-strategies`, `use-dashboard-layout`, `use-journal-layout`, `use-instruments`, `use-market-quotes`, `use-mt5` (вимкнений), `use-media-query` |
| Доменна логіка | `src/lib/<домен>/` | Чисті функції без React: розрахунки, парсинг, правила. Тут живуть тести |
| Сервер → БД | `src/lib/supabase/` | `createServerSupabase()` (сервісний ключ, тільки на сервері), `auth-server.ts` (клієнт Supabase Auth із httpOnly-cookies, лише для `auth.*`), видалення, типи |

### Правила залежностей

- `src/lib` **не імпортує** `src/components` і React. Єдині зв'язки назовні: `import type { JournalTrade }` з `hooks/use-trades` (`journal/advanced-stats`, `journal/utils-trade`, `strategy-control/trade-adapter`) і `NextResponse` і `next/headers` у серверних хелперах (`accounts/account-api`, `auth/current-user`, `auth/auth-api`, `supabase/auth-server`).
- Модулі в `src/lib/<домен>`, які покриті юніт-тестами, імпортують сусідів **відносними шляхами** (`../time/timezone`), а не `@/…`: тести компілюють їх окремо через `tsc` без `tsconfig`-аліасів (`scripts/run-tests.mjs`).
- `src/components/ui/` — лише спільні примітиви, що використовуються в кількох фічах. Файл, потрібний одній фічі, лежить у теці цієї фічі.
- Клієнт ніколи не бачить `SUPABASE_SECRET_KEY` і напряму БД не викликає: усе через `/api/*`.

## Карта `src/`

```
src/
  app/
    layout.tsx, globals.css, typography.css, error.tsx, not-found.tsx, global-error.tsx
    (workspace)/      спільний каркас (сайдбар, шапка, футер) і розділи: page.tsx (старт), home/, overview/, journal/, strategy-control/, market/, calendar/
    terms/, privacy/, cookies/, risk-disclosure/   юридичні тексти (lib/legal/documents.ts), публічні
    unavailable/      «сервіс недоступний» (503, режим обслуговування)
    help/, settings/, profile/, bridge/connect/
    login/, signup/, forgot-password/, reset-password/   вхід, реєстрація, скидання й зміна пароля
    auth/{callback,confirm}/   повернення з листа або Google (створюють сесію)
    api/
      accounts/                 CRUD рахунків;   accounts/[id]/prop-rules — умови проп-рахунку (GET/PATCH, expectedRevision)
      journal/trades/           угоди;   journal/ideas — зв'язати угоди в ідею (ADR 0022)
      strategies/               правила стратегій
      trade-plans/              плани угод Playbook (бар'єр-чекліст перевіряє сервер, ADR 0021)
      deletions/                відкладене остаточне видалення (RPC), сюди middleware перенаправляє DELETE
      preferences/              timezone, journal-layout, dashboard-layout
      auth/                     login, signup, reset, password, logout, google
      me/                       хто увійшов і які розділи бети йому доступні
      instruments/, news/                     каталог інструментів (журнал), економічні новини
      market/sync/, market/strength/          фід MT5 із сервера (машинний токен) і сила валют D/W/M (ADR 0030)
      mt5/{health,history,positions}/         виведені з експлуатації (повертають відповідь про retirement)
  components/
    tabs/             home, overview, journal, strategy-control, market, calendar — по одній вкладці
    overview/         віджети та сітка кастомізованого дашборду, їхні стилі й картки
    accounts/         перемикач рахунків, форма нового рахунку, картки умов і гілки проп-рахунків
    journal/          форма ручної угоди
    strategy-control/ конструктор стратегії і спільні контроли Strategy Control
    home/             круговий «день» (day-dial)
    settings/         мова, часовий пояс (контроли для /settings), підключення Bridge
    layout/           каркас: плаваючий сайдбар (app-sidebar), пошук Ctrl/⌘K (command-palette), меню акаунта, нижня панель на телефоні
    providers/        theme, i18n, timezone, profile
    ui/               примітиви: Button/Input/Select/Panel, Field, Checkbox, DateTimeField, діалоги, Undo-тости, MetricCard, OtpInput + PasswordStrength, TagInput, GhostInput, AutoTextarea
  hooks/              див. таблицю вище
  lib/
    accounts/         модель рахунку, парсинг/валідація, гілки Phase1→2→Funded, Overview-розрахунки, умови проп
    journal/          фільтри, фокус за ID, розкладка колонок, статистика (drawdown, R), форматування угод
    dashboard/        розкладка і реєстр віджетів, «Сьогодні», круговий день
    time/             пояс користувача, торгові сесії, календарні періоди
    market/           інструменти, котирування, watchlist, retirement MT5, сила валют (currency-strength, market-sync, market-feed)
    news/             економічний календар (CSV MT5 → news_events, значення, «сюрприз») і зв'язки угод із новинами
    auth/             правила доступу й CSRF, поточний користувач, створення робочого простору, ліміти входу
    strategy-control/ рушій правил, бібліотека правил, збереження, адаптер угод
    playbook/         ТС власника: конфіг, вікна, ліміти, драбина ризику, план і його чекліст, зіставлення план↔угода, дисципліна
    i18n/             словник і ядро локалізації (en за замовчуванням, uk)
    navigation/       адреси розділів і перенаправлення старих `?tab=`
    legal/            юридичні тексти (Terms, Privacy, Cookies, Risk) і дані оператора
    help/             довідка: FAQ за розділами, «Що нового», гарячі клавіші
    supabase/         серверний клієнт, власник, видалення, типи
    utils.ts          cn() та дрібні утиліти
supabase/migrations/  SQL-міграції (див. [database.md](database.md))
tests/                юніт-тести логіки (`npm test`)
scripts/run-tests.mjs єдина точка запуску тестів
docs/                 ця документація
```

## Вкладки

`home` (за замовчуванням) · `overview` · `journal` · `playbook` · `strategy-control` · `market` · `calendar` — кожна за власною адресою (`/journal`, …). Вигляди журналу теж в адресі: `/journal?review=1`, `?gallery=1`, `?focusTradeIds=…`; тижневий звіт — `/home?report=week&week=…`. Старі `/?tab=…` (і `/?focusTradeIds=…` → журнал) перенаправляються; невідомий `tab` → `/home`. `market` і `calendar` для всіх, крім власника, перекидають на `/home`. Статус кожної вкладки — у [roadmap](../roadmap/ROADMAP.md).

## Ключові правила (деталі — в ADR)

| Тема | Правило | ADR |
|---|---|---|
| Час | У БД лише абсолютні моменти (`timestamptz`, UTC). День/місяць/період — у поясі користувача; ручний ввід часу угоди — у поясі брокера рахунку | [0001](../decisions/0001-time-and-timezones.md) |
| Сесії | Прив'язані до годинника самих ринків, від пояса користувача не залежать | [0002](../decisions/0002-sessions-follow-market-clocks.md) |
| Фінанси угоди | `net = gross − |commission| − |fee| + swap`, рахує сервер; брокерський результат не перераховується | [0003](../decisions/0003-trade-financials.md) |
| Проп-рахунки | Лише ціль, ліміти збитку, мінімум днів, фаза; без EOD/trailing; гілки через `parent_account_id` | [0004](../decisions/0004-prop-rules-simplified.md) |
| Видалення | 10 с на Undo, потім остаточне видалення; не soft delete і не кошик | [0005](../decisions/0005-deferred-deletion-with-undo.md) |
| Доступ | Акаунти Supabase Auth; сесія лише на сервері; кожен запит — у межах `user_id` поточного користувача; закрита бета за запрошеннями | [0017](../decisions/0017-user-accounts-supabase-auth.md) |
| Мови | English за замовчуванням, українська — друга | [0007](../decisions/0007-interface-languages.md) |
| Адаптивність | Сайт повноцінно працює на телефонах і будь-якому екрані | [0008](../decisions/0008-responsive-layout.md) |
| Дашборд | Користувач сам збирає сітку віджетів у «Огляді» | [0009](../decisions/0009-customizable-overview-dashboard.md) |

## Середовище

Змінні: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (або стара назва `…_ANON_KEY`), `SUPABASE_SECRET_KEY` (лише сервер), `VAULT_SITE_ORIGIN`; необов'язкові `MAINTENANCE_MODE=1` (усі сторінки показують «сервіс недоступний» з 503, API — 503 JSON), `AUTH_SIGNUP_MODE`, `NEXT_PUBLIC_AUTH_GOOGLE`, `CALENDAR_SYNC_TOKEN`, `CALENDAR_FEED_TOKEN` (календар для бота власника, ADR 0029), `MARKET_SYNC_TOKEN` і `MARKET_BROKER_ZONE` (фід сили валют, ADR 0030), `POSTHOG_KEY` / `ANALYTICS_SALT` (аналітика, ADR 0026), `SITE_INDEXING=1` і `NEXT_PUBLIC_SITE_URL` (індексація й адреса сайту для прев'ю посилань, ADR 0027) (повний перелік — [runbooks/user-auth-rollout.md](../runbooks/user-auth-rollout.md)). Значень у репозиторії немає; `.env*` у `.gitignore`.

Деплой: Vercel, проєкт підключений до цього репозиторію. Production-гілка — `main` (перевірити в налаштуваннях Vercel, див. roadmap). База: Supabase, проєкт `mqvault-dev`. Preview-деплої користуються тією самою БД, тому не ізолюють дані.

CI (`.github/workflows/ci.yml`) на кожен PR у `main` і push у `main`: lint → типи (`tsc --noEmit`) → `npm test` → `npm run build`; окремо — SQL-міграції (проп-правила, календар, акаунти) на тимчасовому Postgres 17.
