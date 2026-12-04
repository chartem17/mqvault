#!/usr/bin/env bash
# Breaks the LiveUpdate restart loop of the server MT5 (ADR 0030). On start the terminal finds a new build, launches
# liveupdate\terminal64.exe and exits with code 0; systemd sees the main process gone, stops the unit and kills the
# updater with it, so the update never finishes and every start repeats it. This lets one update run to the end
# outside systemd, then starts MT5 through the service again. Run on the server:
#   curl -fsSL https://raw.githubusercontent.com/chartem17/mqvault/main/tools/mt5/update-server-mt5.sh | sudo bash
set -uo pipefail

MT5_USER="${MT5_USER:-mt5}"
SERVICE="${MT5_SERVICE:-mt5-calendar}"
PREFIX="/home/${MT5_USER}/.wine"
MT5_DIR="${PREFIX}/drive_c/Program Files/MetaTrader 5"
WAIT_MIN="${WAIT_MIN:-8}"
[ "$(id -u)" = 0 ] || { echo "запусти через sudo"; exit 1; }
text() { if file "$1" | grep -qi 'UTF-16'; then iconv -f UTF-16 -t UTF-8 "$1"; else cat "$1"; fi | tr -d '\r'; }
tlog() { find "$MT5_DIR/logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-; }
stop_all() {
  systemctl stop "$SERVICE"
  sudo -u "$MT5_USER" env WINEPREFIX="$PREFIX" wineserver -k 2>/dev/null
  sleep 3
  pkill -9 -u "$MT5_USER" -f 'terminal64|metaeditor64|wineserver|Xvfb|xvfb-run' 2>/dev/null
  rm -f /tmp/.X99-lock 2>/dev/null
  sleep 2
}

echo "== версія до: $(stat -c '%y' "$MT5_DIR/terminal64.exe" | cut -d. -f1)"
echo "== зупиняю сервіс"
stop_all

echo "== запускаю MT5 поза сервісом, щоб оновлення завершилось (до ${WAIT_MIN} хв)"
sudo -u "$MT5_USER" setsid env WINEPREFIX="$PREFIX" WINEARCH=win64 WINEDEBUG=-all \
  bash -c 'cd "$1" && exec xvfb-run -a -s "-screen 0 1024x768x16" wine terminal64.exe /portable /config:startup.ini' _ "$MT5_DIR" \
  > /tmp/mt5-update.out 2>&1 < /dev/null &

stable=0
for i in $(seq 1 $((WAIT_MIN * 2))); do
  sleep 30
  running=$(pgrep -u "$MT5_USER" -f 'Program Files.MetaTrader 5.terminal64|wine terminal64' | wc -l)
  updater=$(pgrep -u "$MT5_USER" -f 'liveupdate' | wc -l)
  printf '   %3ds: terminal=%s updater=%s | %s\n' $((i * 30)) "$running" "$updater" "$(text "$(tlog)" | tail -1 | cut -c1-110)"
  # Done when the terminal has stayed up without the updater for two checks in a row.
  if [ "$running" -gt 0 ] && [ "$updater" -eq 0 ]; then stable=$((stable + 1)); else stable=0; fi
  [ "$stable" -ge 2 ] && break
done

echo "== версія після: $(stat -c '%y' "$MT5_DIR/terminal64.exe" | cut -d. -f1)"
echo "== повертаю запуск сервісу"
stop_all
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
text "$(tlog)" | tail -8 | cut -c1-160 | sed 's/^/   /'
free -h | head -2
