#!/usr/bin/env bash
# Read-only health check of the server MT5 with MQVault_ServerSync (ADR 0030); with FIX_WEBREQUEST=1 it also allows
# https://mqvault.vercel.app for WebRequest and reloads systemd. Run on the server:
#   curl -fsSL https://raw.githubusercontent.com/chartem17/mqvault/main/tools/mt5/check-server-sync.sh | sudo bash
set -uo pipefail

MT5_USER="${MT5_USER:-mt5}"
SERVICE="${MT5_SERVICE:-mt5-calendar}"
MT5_DIR="/home/${MT5_USER}/.wine/drive_c/Program Files/MetaTrader 5"
SITE="https://mqvault.vercel.app"

[ "$(id -u)" = 0 ] || { echo "запусти через sudo"; exit 1; }
# MT5 writes most of its files in UTF-16; show them as text either way.
text() { if file "$1" | grep -qi 'UTF-16'; then iconv -f UTF-16 -t UTF-8 "$1"; else cat "$1"; fi | tr -d '\r'; }

echo "== systemd"
systemctl daemon-reload
systemctl is-active "$SERVICE"
systemctl show "$SERVICE" -p ActiveEnterTimestamp -p NRestarts | sed 's/^/   /'

echo "== startup.ini (без паролів)"
text "$MT5_DIR/startup.ini" | grep -viE '^(Password|Login)=' | sed 's/^/   /'

echo "== дозволені адреси WebRequest"
for f in "$MT5_DIR/startup.ini" "$MT5_DIR/config/common.ini"; do
  [ -f "$f" ] && text "$f" | grep -iE '^(WebRequest|WebRequestUrl)=' | sed "s|^|   $(basename "$f"): |"
done

if [ "${FIX_WEBREQUEST:-0}" = 1 ]; then
  echo "== вмикаю WebRequest для ${SITE} у startup.ini"
  cp -p "$MT5_DIR/startup.ini" "$MT5_DIR/startup.ini.bak-$(date +%Y%m%d-%H%M%S)"
  text "$MT5_DIR/startup.ini" > /tmp/startup.$$
  if grep -q '^\[Experts\]' /tmp/startup.$$; then
    sed -i '/^WebRequest=/d; /^WebRequestUrl=/d' /tmp/startup.$$
    sed -i "/^\[Experts\]/a WebRequest=1\nWebRequestUrl=${SITE}" /tmp/startup.$$
  else
    printf '\n[Experts]\nEnabled=1\nAllowLiveTrading=0\nAllowDllImport=0\nWebRequest=1\nWebRequestUrl=%s\n' "$SITE" >> /tmp/startup.$$
  fi
  install -o "$MT5_USER" -g "$MT5_USER" -m 600 /tmp/startup.$$ "$MT5_DIR/startup.ini"; rm -f /tmp/startup.$$
  systemctl restart "$SERVICE"
  echo "   перезапущено, чекаю 90 с"; sleep 90
fi

echo "== лог роботів (останні рядки MQVault)"
LOG="$(find "$MT5_DIR/MQL5/Logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)"
if [ -n "$LOG" ]; then text "$LOG" | grep -iE 'MQVault|ServerSync|initialized|removed|error' | tail -20 | sed 's/^/   /'; else echo "   лог ще не з'явився"; fi

echo "== лог терміналу (останні рядки)"
TLOG="$(find "$MT5_DIR/logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)"
[ -n "$TLOG" ] && text "$TLOG" | grep -iE 'expert|ServerSync|authoriz|webrequest|error' | tail -10 | sed 's/^/   /'

echo "== пам'ять"
free -h | head -2
