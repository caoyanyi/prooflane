#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$EUID" == 0 ]] || { echo 'System timer installation requires root.'; exit 1; }
for unit in prooflane-iterate.service prooflane-iterate.timer; do
  [[ ! -e "/etc/systemd/system/$unit" ]] || { echo "$unit exists; inspect it before replacing."; exit 1; }
done
project_dir="$(pwd)"
node_dir="$(dirname "$(command -v node)")"
state_dir=/data/prooflane-automation
mkdir -p "$state_dir"
chmod 700 "$state_dir"
cat > /etc/systemd/system/prooflane-iterate.service <<EOF
[Unit]
Description=Prooflane bounded autonomous TDD iteration
After=network-online.target
Wants=network-online.target

[Service]
Type=exec
WorkingDirectory=$project_dir
Environment=PATH=$node_dir:/usr/local/bin:/usr/bin:/bin
Environment=PROOFLANE_REPO=$project_dir
Environment=PROOFLANE_AUTOMATION_DIR=$state_dir
ExecStart=/usr/bin/python3 $project_dir/automation/runner.py tick
RuntimeMaxSec=91min
TimeoutStopSec=20
KillMode=control-group
UMask=0077
Nice=10
CPUWeight=25
MemoryHigh=2G
MemoryMax=4G
TasksMax=384
NoNewPrivileges=true
PrivateTmp=true
StandardOutput=journal
StandardError=journal
EOF
cat > /etc/systemd/system/prooflane-iterate.timer <<EOF
[Unit]
Description=Prooflane iteration at 09:00 and 16:00 China time, finite campaign

[Timer]
OnCalendar=*-*-* 09,16:00:00 Asia/Shanghai
Persistent=true
RandomizedDelaySec=30
Unit=prooflane-iterate.service

[Install]
WantedBy=timers.target
EOF
systemd-analyze verify /etc/systemd/system/prooflane-iterate.service /etc/systemd/system/prooflane-iterate.timer
systemctl daemon-reload
systemctl enable --now prooflane-iterate.timer
echo 'Iteration timer installed. State: /data/prooflane-automation/state.json'
echo 'Run now: systemctl start --no-block prooflane-iterate.service'
