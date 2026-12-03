#!/usr/bin/env bash
# The server MT5 asks for a new build on every start, and its LiveUpdate hangs under Wine (ADR 0030). This installs the
# current build with the official installer over the old one (MQL5, config and startup.ini stay; a backup is made
# first), then starts MT5 through the service. Run on the server:
#   curl -fsSL https://raw.githubusercontent.com/chartem17/mqvault/main/tools/mt5/reinstall-server-mt5.sh | sudo bash
set -uo pipefail

MT5_USER="${MT5_USER:-mt5}"
SERVICE="${MT5_SERVICE:-mt5-calendar}"
PREFIX="/home/${MT5_USER}/.wine"
MT5_DIR="${PREFIX}/drive_c/Program Files/MetaTrader 5"
SETUP_URL="https://download.mql5.com/cdn/web/metaquotes.software.corp/mt5/mt5setup.exe"
WAIT_MIN="${WAIT_MIN:-12}"
STAMP="$(date +%Y%m%d-%H%M%S)"
[ "$(id -u)" = 0 ] || { echo "запусти через sudo"; exit 1; }
text() { if file "$1" | grep -qi 'UTF-16'; then iconv -f UTF-16 -t UTF-8 "$1"; else cat "$1"; fi | tr -d '\r'; }
tlog() { find "$MT5_DIR/logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-; }
stop_all() {
  systemctl stop "$SERVICE"
  sudo -u "$MT5_USER" env WINEPREFIX="$PREFIX" wineserver -k 2>/dev/null
  sleep 3
  pkill -9 -u "$MT5_USER" -f 'terminal64|metaeditor64|mt5setup|wineserver|Xvfb|xvfb-run' 2>/dev/null
  rm -f /tmp/.X99-lock 2>/dev/null
  sleep 2
}

BEFORE="$(stat -c '%Y' "$MT5_DIR/terminal64.exe")"
echo "== версія до: $(date -d "@$BEFORE" '+%F %T')"
echo "== зупиняю MT5"
stop_all

BACKUP="/home/${MT5_USER}/mt5-backup-${STAMP}.tar.gz"
echo "== резервна копія налаштувань → ${BACKUP}"
tar -C "$MT5_DIR" -czf "$BACKUP" --exclude='MQL5/Logs' startup.ini config MQL5 2>/dev/null
chown "$MT5_USER:$MT5_USER" "$BACKUP"; chmod 600 "$BACKUP"
ls -lh "$BACKUP" | awk '{print "   " $5}'

echo "== завантажую офіційний установник"
sudo -u "$MT5_USER" curl -fsSL "$SETUP_URL" -o "/home/${MT5_USER}/mt5setup.exe" || { echo "не вдалося завантажити установник"; exit 1; }

echo "== встановлюю (до ${WAIT_MIN} хв)"
sudo -u "$MT5_USER" setsid env WINEPREFIX="$PREFIX" WINEARCH=win64 WINEDEBUG=-all \
  bash -c 'cd "$HOME" && exec xvfb-run -a -s "-screen 0 1024x768x16" wine mt5setup.exe /auto' \
  > /tmp/mt5-setup.out 2>&1 < /dev/null &
for i in $(seq 1 $((WAIT_MIN * 2))); do
  sleep 30
  NOW="$(stat -c '%Y' "$MT5_DIR/terminal64.exe" 2>/dev/null || echo 0)"
  setup=$(pgrep -u "$MT5_USER" -f 'mt5setup' | wc -l)
  printf '   %3ds: установник=%s, terminal64.exe від %s\n' $((i * 30)) "$setup" "$(date -d "@$NOW" '+%F %T')"
  # Done when the program file is new and the installer has quit (or after one more check without it).
  if [ "$NOW" -gt "$BEFORE" ] && [ "$setup" -eq 0 ]; then break; fi
done
AFTER="$(stat -c '%Y' "$MT5_DIR/terminal64.exe")"
stop_all
if [ "$AFTER" -gt "$BEFORE" ]; then echo "== оновлено: $(date -d "@$AFTER" '+%F %T')"; else echo "== УВАГА: terminal64.exe не змінився — надішли вивід Claude"; fi

echo "== перевіряю, що налаштування на місці"
for f in startup.ini MQL5/Presets/mqvault.set MQL5/Experts/MQVault_ServerSync.ex5; do
  if [ -f "$MT5_DIR/$f" ]; then echo "   ок: $f"; else echo "   НЕМАЄ: $f — відновлюю з копії"; tar -C "$MT5_DIR" -xzf "$BACKUP" "$f" 2>/dev/null; fi
done
chown -R "$MT5_USER:$MT5_USER" "$MT5_DIR"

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
text "$(tlog)" | tail -8 | cut -c1-160 | sed 's/^/   /'
free -h | head -2
