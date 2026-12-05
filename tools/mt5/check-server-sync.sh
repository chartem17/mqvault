#!/usr/bin/env bash
# Read-only health check of the server MT5 with MQVault_ServerSync (ADR 0030). With FIX_WEBREQUEST=1 it repairs the
# WebRequest permission: removes an [Experts] section from startup.ini (it overrides the allowed URL list) and restores
# Config/common.ini from /home/mt5/common.ini.good, then restarts MT5. Run on the server:
#   curl -fsSL https://raw.githubusercontent.com/chartem17/mqvault/main/tools/mt5/check-server-sync.sh | sudo bash
set -uo pipefail

MT5_USER="${MT5_USER:-mt5}"
SERVICE="${MT5_SERVICE:-mt5-calendar}"
MT5_DIR="/home/${MT5_USER}/.wine/drive_c/Program Files/MetaTrader 5"
SITE="https://mqvault.vercel.app"
GOOD_COMMON="/home/${MT5_USER}/common.ini.good"  # saved after allowing the URL in Tools > Options > Expert Advisors

[ "$(id -u)" = 0 ] || { echo "запусти через sudo"; exit 1; }
# MT5 writes most of its files in UTF-16; show them as text either way.
text() { if file "$1" | grep -qi 'UTF-16'; then iconv -f UTF-16 -t UTF-8 "$1"; else cat "$1"; fi | tr -d '\r'; }

echo "== systemd"
systemctl daemon-reload
systemctl is-active "$SERVICE"
systemctl show "$SERVICE" -p ActiveEnterTimestamp -p NRestarts | sed 's/^/   /'

echo "== startup.ini (без паролів)"
text "$MT5_DIR/startup.ini" | grep -viE '^(Password|Login)=' | sed 's/^/   /'

echo "== WebRequest"
# MT5 keeps the allowed URLs only in Config/common.ini (encrypted, written by Tools > Options > Expert Advisors).
# An [Experts] section in startup.ini replaces that list on every start and the URL is lost: every send then fails with
# "add the URL ... Allow WebRequest" (2026-12-03 20:46 to 2026-12-04 19:45 UTC). Never add [Experts] to startup.ini.
COMMON="$MT5_DIR/Config/common.ini"
if text "$MT5_DIR/startup.ini" | grep -q '^\[Experts\]'; then
  echo "   ПОМИЛКА: у startup.ini є [Experts] — він затирає дозволену адресу. Виправлення: FIX_WEBREQUEST=1"
else
  echo "   startup.ini без [Experts] — добре"
fi
if [ -f "$COMMON" ] && [ -f "$GOOD_COMMON" ]; then
  cmp -s "$COMMON" "$GOOD_COMMON" && echo "   Config/common.ini = збережена копія" || echo "   Config/common.ini відрізняється від копії ${GOOD_COMMON}"
else
  echo "   немає Config/common.ini або копії ${GOOD_COMMON}: дозвіл треба додати у вікні MT5 (runbook mt5-on-oracle §4)"
fi

if [ "${FIX_WEBREQUEST:-0}" = 1 ]; then
  echo "== прибираю [Experts] зі startup.ini і повертаю збережений common.ini"
  STAMP="$(date +%Y%m%d-%H%M%S)"
  cp -p "$MT5_DIR/startup.ini" "$MT5_DIR/startup.ini.bak-${STAMP}"
  text "$MT5_DIR/startup.ini" | awk '/^\[Experts\]/{skip=1; next} /^\[/{skip=0} !skip' > /tmp/startup.$$
  install -o "$MT5_USER" -g "$MT5_USER" -m 600 /tmp/startup.$$ "$MT5_DIR/startup.ini"; rm -f /tmp/startup.$$
  if [ -f "$GOOD_COMMON" ] && ! cmp -s "$COMMON" "$GOOD_COMMON"; then
    [ -f "$COMMON" ] && cp -p "$COMMON" "${COMMON}.bak-${STAMP}"
    install -o "$MT5_USER" -g "$MT5_USER" -m 644 "$GOOD_COMMON" "$COMMON"
  fi
  systemctl restart "$SERVICE"
  echo "   перезапущено, чекаю 150 с"; sleep 150
fi

echo "== лог роботів (останні рядки MQVault)"
# Wine keeps the case MT5 created: the folder is MQL5/logs on the server
LOG="$(find "$MT5_DIR/MQL5" -maxdepth 2 -ipath '*/logs/*' -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)"
if [ -n "$LOG" ]; then
  text "$LOG" | grep -iE 'MQVault|ServerSync|initialized|removed|error' | tail -20 | sed 's/^/   /'
  # the newest line of each part decides: older failures stay in the log after a fix
  for part in 'MQVault sync:' 'MQVault market sync:'; do
    if text "$LOG" | grep -F "$part" | tail -1 | grep -q 'Allow WebRequest'; then
      echo "   ПОМИЛКА: «${part}» — WebRequest заборонено (див. блок WebRequest вище)"
    fi
  done
else echo "   лог ще не з'явився"; fi

echo "== лог терміналу (останні рядки)"
TLOG="$(find "$MT5_DIR/logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)"
[ -n "$TLOG" ] && text "$TLOG" | grep -iE 'expert|ServerSync|authoriz|webrequest|error' | tail -10 | sed 's/^/   /'

echo "== пам'ять"
free -h
# MT5 under its systemd cap (MemoryHigh/MemoryMax): current, peak since start and swap (MQ-31 baseline, ADR 0032)
systemctl show "$SERVICE" -p MemoryCurrent -p MemoryPeak -p MemorySwapCurrent -p MemoryHigh -p MemoryMax \
  | awk -F= '{ v=$2; if (v ~ /^[0-9]+$/) v=sprintf("%.0f MB", v/1048576); print "   " $1 " = " v }'
echo "   найбільші процеси (RSS, МБ):"
ps -eo rss=,user=,comm= --sort=-rss | head -6 | awk '{ printf "   %6.0f  %-8s %s\n", $1/1024, $2, $3 }'

echo "== історія котирувань MT5 на диску"
du -sh "$MT5_DIR"/bases/*/history 2>/dev/null | sed 's/^/   /' || echo "   немає bases/*/history"
