#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .runtime
chmod 700 .runtime
case "${1:-status}" in
  start)
    if [[ -f .runtime/service.pid ]] && kill -0 "$(cat .runtime/service.pid)" 2>/dev/null; then
      echo "Prooflane already running (PID $(cat .runtime/service.pid))."; exit 0
    fi
    [[ -f dist/server/index.js ]] || { echo 'Run npm ci && npm run build first.'; exit 1; }
    node_bin="$(command -v node)"
    nohup setsid "$node_bin" --env-file-if-exists=.env dist/server/index.js >> .runtime/server.log 2>&1 < /dev/null &
    echo "$!" > .runtime/service.pid
    echo "Started PID $!. Logs: $(pwd)/.runtime/server.log"
    ;;
  stop)
    if [[ -f .runtime/service.pid ]]; then
      pid="$(cat .runtime/service.pid)"
      if [[ -r "/proc/$pid/cmdline" ]] && tr '\0' ' ' < "/proc/$pid/cmdline" | grep -q 'dist/server/index.js'; then
        kill -TERM "$pid"; echo "Sent SIGTERM to PID $pid."
      else echo 'Recorded process is absent or no longer a Prooflane server.'; fi
      rm -f .runtime/service.pid
    else echo 'No detached service PID recorded.'; fi
    ;;
  status)
    if [[ -f .runtime/service.pid ]] && kill -0 "$(cat .runtime/service.pid)" 2>/dev/null; then
      echo "Detached server PID $(cat .runtime/service.pid) is alive."
    else echo 'Detached server is not running. Check systemctl status prooflane if using systemd.'; fi
    ;;
  logs) tail -n 80 -f .runtime/server.log ;;
  *) echo 'Usage: scripts/service.sh start|stop|status|logs'; exit 1 ;;
esac
