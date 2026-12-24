#!/usr/bin/env bash
set -euo pipefail

# 옛 회사 PC(WSL) 구성용이다. **F1 에서는 돌리지 않는다** — nexus.timer 까지 켜는데,
# F1 은 Docker 재시작 정책만으로 올라오고 타이머가 부팅 때 nginx 를 끊을 수 있다.
# F1 에 OOM 알림만 설치하는 방법은 docs/setup/OPERATIONS_RECOVERY.md 에 있다.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

sudo install -m 0644 "$ROOT_DIR/systemd/nexus.service" /etc/systemd/system/nexus.service
sudo install -m 0644 "$ROOT_DIR/systemd/nexus.timer" /etc/systemd/system/nexus.timer
sudo install -m 0644 "$ROOT_DIR/systemd/nexus-oom-alert.service" /etc/systemd/system/nexus-oom-alert.service
sudo systemctl daemon-reload
sudo systemctl disable --now nexus.service
sudo systemctl enable --now nexus.timer
# OOM 감시: 컨테이너 OOM-kill 시 Discord OPERATION 채널로 알림.
sudo systemctl enable --now nexus-oom-alert.service

echo "Installed nexus.timer. It restores existing containers 20 seconds after boot."
echo "Installed nexus-oom-alert.service. It alerts Discord when a container is OOM-killed."
