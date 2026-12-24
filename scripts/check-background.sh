#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .runtime
chmod 700 .runtime
if [[ "${1:-}" == '--worker' ]]; then
  exec 9>.runtime/check.lock
  flock -n 9 || { echo 'Another verification job is active.'; exit 1; }
  echo running > .runtime/check.status
  trap 'code=$?; if (( code == 0 )); then echo passed > .runtime/check.status; else echo "failed:$code" > .runtime/check.status; fi' EXIT
  npm run check
else
  nohup setsid bash "$0" --worker > .runtime/check.log 2>&1 < /dev/null &
  echo "$!" > .runtime/check.pid
  echo "Verification detached. PID: $!. Status: .runtime/check.status; log: .runtime/check.log"
fi
