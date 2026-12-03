#!/usr/bin/env bash
# The server MT5 starts its stale LiveUpdate on every start and exits (ADR 0030). Moves the pending update out of the
# terminal's data folder (kept as a backup), then starts MT5 through the service and shows the build it runs.
# Run on the server:
#   curl -fsSL https://raw.githubusercontent.com/chartem17/mqvault/main/tools/mt5/clear-liveupdate.sh | sudo bash
set -uo pipefail

MT5_USER="${MT5_USER:-mt5}"
SERVICE="${MT5_SERVICE:-mt5-calendar}"
PREFIX="/home/${MT5_USER}/.wine"
MT5_DIR="${PREFIX}/drive_c/Program Files/MetaTrader 5"
DATA_ROOT="${PREFIX}/drive_c/users/${MT5_USER}/AppData/Roaming/MetaQuotes/Terminal"
STAMP="$(date +%Y%m%d-%H%M%S)"
[ "$(id -u)" = 0 ] || { echo "запусти через sudo"; exit 1; }
text() { if file "$1" | grep -qi 'UTF-16'; then iconv -f UTF-16 -t UTF-8 "$1"; else cat "$1"; fi | tr -d '\r'; }
tlog() { find "$MT5_DIR/logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-; }

echo "== зупиняю MT5"
systemctl stop "$SERVICE"
sudo -u "$MT5_USER" env WINEPREFIX="$PREFIX" wineserver -k 2>/dev/null
sleep 3
pkill -9 -u "$MT5_USER" -f 'terminal64|metaeditor64|wineserver|Xvfb|xvfb-run' 2>/dev/null
rm -f /tmp/.X99-lock 2>/dev/null

echo "== застрягле оновлення"
found=0
for dir in "$DATA_ROOT"/*/liveupdate "$MT5_DIR/liveupdate"; do
  [ -d "$dir" ] || continue
  found=1
  echo "   $dir: $(du -sh "$dir" | cut -f1), $(find "$dir" -type f | wc -l) файлів"
  mv "$dir" "${dir}.stuck-${STAMP}"
  echo "   → перенесено в ${dir##*/}.stuck-${STAMP}"
done
[ "$found" = 1 ] || echo "   теки liveupdate не знайдено"

echo "== збірка MT5 за логом (до)"
text "$(tlog)" | grep -ioE 'build [0-9]+' | tail -1 | sed 's/^/   /'

echo "== запускаю через сервіс, чекаю 2 хв"
systemctl daemon-reload
systemctl reset-failed "$SERVICE" 2>/dev/null
systemctl start "$SERVICE"
sleep 120

echo "== стан"
systemctl is-active "$SERVICE"
systemctl show "$SERVICE" -p NRestarts -p ActiveEnterTimestamp | sed 's/^/   /'
pgrep -u "$MT5_USER" -af 'terminal64' | cut -c1-120 || echo "   terminal64 не працює"
echo "== лог роботів"
LOG="$(find "$MT5_DIR/MQL5/Logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)"
if [ -n "$LOG" ]; then text "$LOG" | grep -iE 'MQVault|ServerSync|initialized|removed|error|failed' | tail -12 | cut -c1-160 | sed 's/^/   /'; else echo "   лог ще не з'явився"; fi
echo "== лог терміналу"
text "$(tlog)" | tail -10 | cut -c1-160 | sed 's/^/   /'
free -h | head -2
