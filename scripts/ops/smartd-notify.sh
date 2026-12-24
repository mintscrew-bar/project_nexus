#!/usr/bin/env bash
#
# 디스크(SMART) 경고를 디스코드로 보낸다 (2026-12 전수 점검 O-M12)
#
# 왜 필요한가: F1 은 NVMe 한 개에 운영 DB 와 로컬 백업이 같이 있다. 디스크가 죽으면
# R2 의 essential 과 최대 6일 전 full 만 남는다. 죽기 전에 나오는 신호(수명 소진,
# 미디어 오류, 예비 블록 부족, 과열)를 놓치지 않으려는 것이다.
#
# 이 스크립트는 cron 이 아니라 smartd 가 부른다. NVMe 의 SMART 값은 root 만 읽을 수 있어서
# 유저 crontab 으로는 못 본다. smartd(패키지 smartmontools)가 root 로 돌며 30분마다 검사하고,
# 문제가 생기면 이 스크립트를 실행한다.
#
# 설치 (F1 에서 한 번, sudo 필요):
#   sudo apt-get install -y smartmontools
#   # /etc/smartd.conf 의 DEVICESCAN 줄을 아래로 바꾼다
#   #   DEVICESCAN -a -W 0,70,80 -m root -M exec /home/haru/projects/nexus/scripts/ops/smartd-notify.sh
#   sudo systemctl restart smartmontools
#   시험: 위 줄 끝에 `-M test` 를 잠깐 붙여 재시작하면 시험 알림이 한 번 온다. 확인 뒤 지운다.
#
# smartd 가 넘겨주는 환경변수: SMARTD_DEVICE, SMARTD_FAILTYPE, SMARTD_MESSAGE
set -uo pipefail

# root 로 실행되므로 $HOME 이 /root 다. 웹훅이 든 파일은 이 저장소 주인의 홈에 있다.
SCRIPT_PATH="$(readlink -f "${BASH_SOURCE[0]}")"
OWNER="$(stat -c %U "$SCRIPT_PATH" 2>/dev/null || echo haru)"
OWNER_HOME="$(getent passwd "$OWNER" | cut -d: -f6)"
ENV_FILE="${NEXUS_OPS_ENV:-${OWNER_HOME:-/home/haru}/.config/nexus-ops.env}"
# shellcheck source=/dev/null
[ -r "$ENV_FILE" ] && . "$ENV_FILE"

WEBHOOK="${SMART_ALERT_WEBHOOK:-${NEXUS_OPS_WEBHOOK:-}}"
DEVICE="${SMARTD_DEVICE:-알 수 없음}"
TYPE="${SMARTD_FAILTYPE:-알 수 없음}"
MESSAGE="${SMARTD_MESSAGE:-(내용 없음)}"

# 웹훅이 없어도 흔적은 남긴다 — journalctl -t nexus-smart 로 볼 수 있다.
logger -t nexus-smart "device=$DEVICE type=$TYPE message=$MESSAGE" 2>/dev/null || true
if [ -z "$WEBHOOK" ]; then
  echo "[smartd-notify] 웹훅 미설정(NEXUS_OPS_WEBHOOK) — 알림 생략 ($ENV_FILE)" >&2
  exit 0
fi

if [ "$TYPE" = "EmailTest" ]; then
  TEXT="🧪 **NEXUS 디스크 경고 시험** — \`${DEVICE}\` 의 SMART 감시가 연결됐습니다."
else
  TEXT="🚨 **NEXUS 디스크 경고** — \`${DEVICE}\` (${TYPE})
${MESSAGE}
이 디스크에 운영 DB 와 로컬 백업이 같이 있습니다. \`sudo smartctl -a ${DEVICE}\` 로 확인하고, R2 백업이 최신인지 봐 주세요."
fi

# smartd 의 문구에는 따옴표·줄바꿈이 섞일 수 있어 JSON 으로 만든다.
curl -fsS -X POST -H "Content-Type: application/json" -d @- "$WEBHOOK" >/dev/null <<JSON || echo "[smartd-notify] 알림 전송 실패" >&2
{"content": $(printf '%s' "$TEXT" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))')}
JSON
