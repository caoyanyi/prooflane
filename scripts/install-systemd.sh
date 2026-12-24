#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$EUID" == 0 ]] || { echo 'Installing a system service requires root.'; exit 1; }
[[ -f dist/server/index.js ]] || { echo 'Build the app first.'; exit 1; }
app_dir="$(pwd)"
node_bin="$(command -v node)"
mkdir -p .runtime
if [[ -e /etc/systemd/system/prooflane.service ]]; then
  echo 'prooflane.service already exists. Review the existing unit before replacing it.'; exit 1
fi
cat > /etc/systemd/system/prooflane.service <<EOF
[Unit]
Description=Prooflane local model evaluation workspace
After=network.target

[Service]
Type=simple
WorkingDirectory=$app_dir
ExecStart=$node_bin --env-file-if-exists=.env dist/server/index.js
Restart=on-failure
RestartSec=3
TimeoutStopSec=15
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=$app_dir/.runtime
Environment=NODE_ENV=production
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now prooflane.service
echo 'Installed prooflane.service. Inspect: systemctl status prooflane; logs: journalctl -u prooflane -f'
