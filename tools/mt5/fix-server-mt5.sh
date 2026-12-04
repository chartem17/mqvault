#!/usr/bin/env bash
# Fixes a restart loop of the server MT5 (ADR 0030): the service starts terminal64.exe, it exits after a few seconds
# with status 0 because another MT5 copy already runs from the same folder (e.g. started by hand outside systemd).
# Shows what runs, stops every Wine process of the mt5 user, then starts MT5 again through the service only.
# Run on the server:
#   curl -fsSL https://raw.githubusercontent.com/chartem17/mqvault/main/tools/mt5/fix-server-mt5.sh | sudo bash
set -uo pipefail

MT5_USER="${MT5_USER:-mt5}"
SERVICE="${MT5_SERVICE:-mt5-calendar}"
MT5_DIR="/home/${MT5_USER}/.wine/drive_c/Program Files/MetaTrader 5"
[ "$(id -u)" = 0 ] || { echo "запусти через sudo"; exit 1; }
text() { if file "$1" | grep -qi 'UTF-16'; then iconv -f UTF-16 -t UTF-8 "$1"; else cat "$1"; fi | tr -d '\r'; }

echo "== процеси MT5 / Wine користувача ${MT5_USER} (до)"
ps -o pid,etime,cgroup:60,args -u "$MT5_USER" 2>/dev/null | grep -iE 'terminal64|metaeditor|wineserver|xvfb|Xvfb' | grep -v grep | cut -c1-200 || echo "   немає"

echo "== додаткові налаштування сервісу"
for f in /etc/systemd/system/"${SERVICE}".service.d/*.conf; do [ -f "$f" ] && { echo "-- $f"; cat "$f"; }; done
PRE="$(systemctl show "$SERVICE" -p ExecStartPre --value | grep -o 'path=[^ ;]*' | head -1 | cut -d= -f2)"
[ -n "$PRE" ] && [ -f "$PRE" ] && { echo "-- $PRE"; head -30 "$PRE"; }

echo "== зупиняю сервіс і всі копії MT5"
systemctl stop "$SERVICE"
sudo -u "$MT5_USER" env WINEPREFIX="/home/${MT5_USER}/.wine" wineserver -k 2>/dev/null
sleep 3
pkill -u "$MT5_USER" -f 'terminal64|metaeditor64|wineserver|Xvfb' 2>/dev/null
sleep 2
pkill -9 -u "$MT5_USER" -f 'terminal64|metaeditor64|wineserver|Xvfb' 2>/dev/null
rm -f /tmp/.X99-lock 2>/dev/null
ps -u "$MT5_USER" -o pid,args 2>/dev/null | grep -iE 'terminal64|wineserver|Xvfb' | grep -v grep || echo "   усі зупинені"

echo "== запускаю через сервіс, чекаю 2 хв"
systemctl daemon-reload
systemctl reset-failed "$SERVICE" 2>/dev/null
systemctl start "$SERVICE"
sleep 120

echo "== стан"
systemctl is-active "$SERVICE"
systemctl show "$SERVICE" -p NRestarts -p ActiveEnterTimestamp | sed 's/^/   /'
ps -o pid,etime,args -u "$MT5_USER" 2>/dev/null | grep -i 'terminal64' | grep -v grep | cut -c1-120 || echo "   terminal64 не працює"

echo "== лог роботів"
LOG="$(find "$MT5_DIR/MQL5/Logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)"
if [ -n "$LOG" ]; then echo "   ($(basename "$LOG"))"; text "$LOG" | grep -iE 'MQVault|ServerSync|initialized|removed|error|failed' | tail -15 | sed 's/^/   /'; else echo "   лог ще не з'явився"; fi
echo "== лог терміналу"
TLOG="$(find "$MT5_DIR/logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)"
[ -n "$TLOG" ] && text "$TLOG" | tail -12 | cut -c1-160 | sed 's/^/   /'
free -h | head -2
