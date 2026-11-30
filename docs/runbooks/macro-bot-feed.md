# Telegram-бот власника бере календар із MQVault

[ADR 0029](../decisions/0029-macro-bot-and-server-mt5.md). Бот (`mqmacro`, Python, сервер Oracle) замість неофіційного Forex Factory бере розклад, прогнози й факти **з календаря MT5 у MQVault** — усі 8 валют, з історією й ревізіями. FF лишається запасним, BLS/FRED — офіційні уточнення США. Бот — особистий інструмент власника; дані MT5 — `license_scope = private`.

## Доступ
- Окремий токен **лише для читання** `CALENDAR_FEED_TOKEN` (≥ 32 символи). Не той, що в роботі MT5 (`CALENDAR_SYNC_TOKEN` пише в календар) — злитий токен бота нічого не зламає.
- Згенерувати на сервері: `openssl rand -hex 32`. Записати в `.env` бота й **самому власнику** додати змінну у Vercel (Settings → Environment Variables, Production), потім Redeploy. Через чат не передавати.
- Без змінної у Vercel ендпоінт відповідає 503, з неправильним токеном — 401 (з паузою 0.5 с).

## Запит
```
GET https://mqvault.vercel.app/api/economic-calendar/feed
    ?from=<ISO UTC>&to=<ISO UTC>          # вікно до 93 днів; за замовчуванням −1 день … +7 днів
    &currencies=USD,EUR,GBP               # необов'язково; за замовчуванням усі 8
    &impact=high,medium,holiday           # за замовчуванням саме так
    &changed_since=<cursor з попередньої відповіді>   # необов'язково; ≤ 31 день назад
Authorization: Bearer <CALENDAR_FEED_TOKEN>
```
Відповідь:
```json
{ "serverTime": "…", "cursor": "<найновіший updatedAt у відповіді або null>", "truncated": false,
  "events": [ { "id", "time", "currency", "country", "title", "impact", "eventType", "allDay", "tentative",
                "actual", "forecast", "previous",            // текст для показу: "250K", "0.3%"
                "actualValue", "forecastValue", "previousValue", "revisedPreviousValue", "unit",
                "surprise",                                   // (actual − forecast) / |forecast|, null коли невідомо
                "forecastSuspect", "eventCode", "seriesId", "updatedAt", "source": "mt5" } ] }
```
`time` — UTC; показувати в поясі власника. `forecastValue = null`, якщо прогноз у джерелі явно помилковий (`forecastSuspect`).

## Як опитувати
- Раз на 15 хв — тиждень уперед без `changed_since`: розклад, нагадування, ранковий огляд, `/week`.
- **Біля релізу** (від T−2 хв до T+10 хв для подій рівня 1–2) — кожні 5–10 с з `changed_since=<cursor>`: щойно в події з'явиться `actual`, слати результат. Робот MT5 оновлює дані кожні 10 с, тож затримка — секунди.
- Решту часу — раз на хвилину з `changed_since`, щоб ловити перенесення й уточнені прогнози.
- Відповідність рівнів бота: `eventCode` (напр. `nonfarm-payrolls`, `cpi`, `fomc-rate-decision`) + `currency` → рівень 1/2 у налаштуваннях бота.

## Запасний шлях
Якщо фід не відповідає або дані застарілі (в подіях тижня немає жодного `updatedAt` за останні 2 доби, або порожній тиждень) — бот бере розклад із Forex Factory, як зараз, і раз на день пише власнику: «календар MQVault не оновлюється — перевір MT5 на сервері». BLS/FRED лишаються для офіційних цифр і ревізій США.

## Навантаження
Бот і MT5 тягнуть кожну подію один раз, незалежно від кількості читачів. Якщо бот колись стане публічним: Telegram дозволяє ≈30 повідомлень/с у різні чати (1000 читачів ≈ 35 с на розсилку), тому термінові сповіщення — через канал (одне повідомлення, Telegram доставляє всім), а джерела даних — ліцензовані (MT5 і FF — лише приватно).
