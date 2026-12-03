#!/usr/bin/env bash
# Keeps the server MT5 out of the LiveUpdate restart loop for good (ADR 0030): before every start of the service a
# pending update is removed, so the terminal starts on its installed build. To move to a new build later, run
# reinstall-server-mt5.sh (official installer). Also prints the robots' log. Run on the server:
#   curl -fsSL https://raw.githubusercontent.com/chartem17/mqvault/main/tools/mt5/guard-liveupdate.sh | sudo bash
set -uo pipefail

MT5_USER="${MT5_USER:-mt5}"
SERVICE="${MT5_SERVICE:-mt5-calendar}"
PREFIX="/home/${MT5_USER}/.wine"
MT5_DIR="${PREFIX}/drive_c/Program Files/MetaTrader 5"
[ "$(id -u)" = 0 ] || { echo "запусти через sudo"; exit 1; }
text() { if file "$1" | grep -qi 'UTF-16'; then iconv -f UTF-16 -t UTF-8 "$1"; else cat "$1"; fi | tr -d '\r'; }

echo "== запобіжник від зациклення оновлення"
cat > /usr/local/bin/mt5-skip-liveupdate <<EOF
#!/bin/bash
# Installed by MQVault tools/mt5/guard-liveupdate.sh: a pending LiveUpdate hangs under Wine and makes MT5 exit on
# every start, so it is removed before the service starts the terminal.
rm -rf "${PREFIX}/drive_c/users/${MT5_USER}/AppData/Roaming/MetaQuotes/Terminal/"*/liveupdate "${MT5_DIR}/liveupdate"
exit 0
EOF
chmod 755 /usr/local/bin/mt5-skip-liveupdate
mkdir -p "/etc/systemd/system/${SERVICE}.service.d"
printf '[Service]\nExecStartPre=/usr/local/bin/mt5-skip-liveupdate\n' > "/etc/systemd/system/${SERVICE}.service.d/skip-liveupdate.conf"
systemctl daemon-reload
systemctl show "$SERVICE" -p ExecStartPre --value | grep -o 'path=[^ ;]*' | sed 's/^/   /'
echo "   діє з наступного запуску; MT5 зараз не перезапускається"

echo "== стан"
systemctl is-active "$SERVICE"
systemctl show "$SERVICE" -p NRestarts -p ActiveEnterTimestamp | sed 's/^/   /'
echo "== лог роботів"
LOG="$(find "$MT5_DIR/MQL5/Logs" -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)"
if [ -n "$LOG" ]; then text "$LOG" | grep -iE 'MQVault|ServerSync|error|failed' | tail -12 | cut -c1-170 | sed 's/^/   /'; else echo "   лог ще не з'явився"; fi
free -h | head -2
