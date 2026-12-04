#!/usr/bin/env bash
# Installs MQVault_ServerSync (calendar + currency strength feed, ADR 0030) into the server MT5 set up by
# docs/runbooks/mt5-on-oracle.md, replacing MQVault_CalendarSync. Run on the server:
#   curl -fsSL https://raw.githubusercontent.com/chartem17/mqvault/main/tools/mt5/install-server-sync.sh | sudo MARKET_SYNC_TOKEN=<token> bash
# Idempotent: safe to run again (e.g. with a new token). Backs up every file it changes (*.bak-<time>).
set -euo pipefail

BRANCH="${MQVAULT_BRANCH:-main}"
RAW="https://raw.githubusercontent.com/chartem17/mqvault/${BRANCH}/tools/mt5"
MT5_USER="${MT5_USER:-mt5}"
SERVICE="${MT5_SERVICE:-mt5-calendar}"
WINEPREFIX_DIR="/home/${MT5_USER}/.wine"
MT5_DIR="${WINEPREFIX_DIR}/drive_c/Program Files/MetaTrader 5"
EXPERTS="${MT5_DIR}/MQL5/Experts"
PRESET="${MT5_DIR}/MQL5/Presets/mqvault.set"
STARTUP="${MT5_DIR}/startup.ini"
STAMP="$(date +%Y%m%d-%H%M%S)"

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nПОМИЛКА: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "запусти через sudo"
TOKEN="${MARKET_SYNC_TOKEN:-}"
[ "${#TOKEN}" -ge 32 ] || die "MARKET_SYNC_TOKEN не заданий або коротший за 32 символи"
[[ "$TOKEN" =~ ^[A-Za-z0-9_-]+$ ]] || die "токен має містити лише літери, цифри, _ або -"
[ -d "$MT5_DIR" ] || die "не знайдено MT5 у $MT5_DIR"
[ -f "$PRESET" ] || die "не знайдено $PRESET (налаштування календаря)"
[ -f "$STARTUP" ] || die "не знайдено $STARTUP"

say "1/6 Завантажую робота (гілка ${BRANCH})"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
for f in MQVault_ServerSync.mq5 MQVault_MarketCore.mqh; do
  curl -fsSL "${RAW}/${f}" -o "${TMP}/${f}" || die "не вдалося завантажити ${f}"
done
install -o "$MT5_USER" -g "$MT5_USER" -m 644 "${TMP}/MQVault_ServerSync.mq5" "${TMP}/MQVault_MarketCore.mqh" "$EXPERTS/"

say "2/6 Компілюю в MetaEditor"
rm -f "$EXPERTS/MQVault_ServerSync.ex5" "$EXPERTS/MQVault_ServerSync.log"
EDITOR_EXE="$(find "$MT5_DIR" -maxdepth 1 -iname 'metaeditor64.exe' | head -1)"
[ -n "$EDITOR_EXE" ] || die "не знайдено MetaEditor64.exe у $MT5_DIR"
sudo -u "$MT5_USER" env WINEPREFIX="$WINEPREFIX_DIR" WINEARCH=win64 WINEDEBUG=-all \
  bash -c 'cd "$1" && timeout 300 xvfb-run -a wine "$(basename "$2")" /portable /compile:"MQL5\\Experts\\MQVault_ServerSync.mq5" /log:"MQL5\\Experts\\MQVault_ServerSync.log"' _ "$MT5_DIR" "$EDITOR_EXE" || true
if [ -f "$EXPERTS/MQVault_ServerSync.log" ]; then
  iconv -f UTF-16 -t UTF-8 "$EXPERTS/MQVault_ServerSync.log" 2>/dev/null | tail -5 || tail -5 "$EXPERTS/MQVault_ServerSync.log"
fi
[ -f "$EXPERTS/MQVault_ServerSync.ex5" ] || die "компіляція не вдалась — надішли Claude вивід вище"

say "3/6 Додаю токен у налаштування (${PRESET})"
cp -p "$PRESET" "${PRESET}.bak-${STAMP}"
ENC=utf8
if file "$PRESET" | grep -qi 'UTF-16'; then ENC=utf16; fi
if [ "$ENC" = utf16 ]; then iconv -f UTF-16 -t UTF-8 "$PRESET" > "$TMP/set.txt"; else cp "$PRESET" "$TMP/set.txt"; fi
sed -i 's/\r$//; /^InpMarketToken=/d' "$TMP/set.txt"
printf 'InpMarketToken=%s\n' "$TOKEN" >> "$TMP/set.txt"
if [ "$ENC" = utf16 ]; then
  { printf '\xff\xfe'; sed 's/$/\r/' "$TMP/set.txt" | iconv -f UTF-8 -t UTF-16LE; } > "$PRESET"
else
  cp "$TMP/set.txt" "$PRESET"
fi
chown "$MT5_USER:$MT5_USER" "$PRESET"; chmod 600 "$PRESET"

say "4/6 Перемикаю автозапуск на MQVault_ServerSync"
cp -p "$STARTUP" "${STARTUP}.bak-${STAMP}"
if grep -q '^Expert=' "$STARTUP"; then
  sed -i 's/^Expert=.*/Expert=MQVault_ServerSync/' "$STARTUP"
else
  die "у startup.ini немає рядка Expert= — перевір секцію [StartUp]"
fi
# The allowed WebRequest URL lives only in Config/common.ini (encrypted, so it can't be grepped). An [Experts] section in
# startup.ini wipes it on every start, so it must not be there (incident 2026-12-03/04).
if tr -d '\0\r' < "$STARTUP" | grep -q '^\[Experts\]'; then
  echo "Увага: у startup.ini є [Experts] — він затирає дозволену адресу WebRequest. Прибери його: FIX_WEBREQUEST=1 check-server-sync.sh"
fi
if [ ! -f "${MT5_DIR}/Config/common.ini" ]; then
  echo "Увага: немає Config/common.ini — дозволь https://mqvault.vercel.app у вікні MT5 (runbook mt5-on-oracle §4)"
fi

say "5/6 Перезапускаю MT5 (${SERVICE})"
systemctl daemon-reload
systemctl restart "$SERVICE"
sleep 90

say "6/6 Перевірка"
systemctl is-active "$SERVICE" || true
LOG_DIR="${MT5_DIR}/MQL5/Logs"
LAST_LOG="$(ls -t "$LOG_DIR"/*.log 2>/dev/null | head -1 || true)"
if [ -n "$LAST_LOG" ]; then
  (iconv -f UTF-16 -t UTF-8 "$LAST_LOG" 2>/dev/null || cat "$LAST_LOG") | grep -iE 'MQVault|error' | tail -15
else
  echo "Лог MT5 ще не з'явився"
fi
free -h | head -2
echo
echo "Готово. Відкат: cp \"${STARTUP}.bak-${STAMP}\" \"${STARTUP}\" && cp \"${PRESET}.bak-${STAMP}\" \"${PRESET}\" && systemctl restart ${SERVICE}"
