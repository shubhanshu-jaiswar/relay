#!/bin/bash
# Reinstall Meeting CRM worker after VM replacement wipes /etc/systemd
set -e
grep -E '^(HTTPS_PROXY|HTTP_PROXY)=' /home/hatch/workspace/whatsapp-webapp/.env > /tmp/proxy.env
sudo tee /etc/systemd/system/meeting-crm-worker.service > /dev/null <<'EOF'
[Unit]
Description=Meeting CRM Antigravity Summary Worker
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/home/hatch/workspace/meeting-crm/worker
Environment=HOME=/home/hatch
Environment=NODE_USE_ENV_PROXY=1
EnvironmentFile=/home/hatch/workspace/meeting-crm/worker/.env
EnvironmentFile=/tmp/proxy.env
ExecStart=/usr/bin/node /home/hatch/workspace/meeting-crm/worker/worker.mjs
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now meeting-crm-worker
sleep 5
systemctl is-active meeting-crm-worker
