#!/usr/bin/env bash
#
# 운영 컨테이너 상태 경고 (2026-12 전수 점검 O-M12)
#
# 왜 필요한가:
#   - healthcheck 는 5개 서비스에 걸려 있지만, unhealthy 가 돼도 아무 일도 일어나지 않는다.
#     Docker 는 unhealthy 컨테이너를 재시작하지 않고, 알려 주지도 않는다.
#   - `restart: unless-stopped` 는 죽은 컨테이너를 조용히 다시 올린다. 상한을 넘어 죽고
#     다시 뜨기를 반복해도 사이트가 "가끔 끊긴다"로만 보인다.
#   - 사람이 작업하느라 `stop` 해 둔 컨테이너는 재부팅 뒤에도 올라오지 않는다. 잊기 쉽다.
#
# 하는 일 (5분마다, 알리기만 한다 — 재시작은 하지 않는다):
#   - 기대하는 컨테이너가 없거나, running 이 아니거나, unhealthy 이거나,
#     지난 확인 뒤 재시작 횟수가 늘었으면 디스코드로 알린다.
#   - 같은 문제로는 6시간에 한 번만 알리고, 문제의 종류가 바뀌면 바로 다시 알린다.
#   - 풀리면 복구 소식을 알린다.
#
# 재시작을 자동으로 하지 않는 이유: unhealthy 의 원인이 DB 나 디스크일 때 api 를 계속
# 재시작하면 로그만 밀려나고 상황이 나빠진다. 무엇이 죽었는지 사람이 먼저 본다.
#
# 설치: scripts/ops/install-cron.sh (sudo 불필요, 유저 crontab)
# 수동 실행: scripts/ops/container-health-alert.sh
set -uo pipefail

# 웹훅은 정리·백업·디스크·DNS 경고 스크립트와 같은 파일을 공유한다.
ENV_FILE="${NEXUS_OPS_ENV:-$HOME/.config/nexus-ops.env}"
# shellcheck source=/dev/null
[ -r "$ENV_FILE" ] && . "$ENV_FILE"

# 항상 떠 있어야 하는 컨테이너. uptime-kuma 는 감시 도구라 빠져도 사이트는 돈다 —
# 넣고 싶으면 HEALTH_ALERT_CONTAINERS 로 덮어쓴다.
CONTAINERS="${HEALTH_ALERT_CONTAINERS:-nexus-postgres nexus-redis nexus-api nexus-web nexus-nginx nexus-cloudflared}"
COOLDOWN_SECONDS="${HEALTH_ALERT_COOLDOWN:-21600}"
STATE_DIR="${HEALTH_ALERT_STATE_DIR:-$HOME/.cache/nexus-health-alert}"
STATE_FILE="$STATE_DIR/alert.state"   # "<시작 시각> <마지막 알림 시각> <문제 요약의 해시>"
COUNTS_FILE="$STATE_DIR/restarts"     # "<이름> <컨테이너 ID> <재시작 횟수>" 줄들
mkdir -p "$STATE_DIR"

log() { echo "[health-alert] $*"; }

send() {
  local webhook="${HEALTH_ALERT_WEBHOOK:-${NEXUS_OPS_WEBHOOK:-}}"
  if [ -z "$webhook" ]; then
    echo "[health-alert] 웹훅 미설정(NEXUS_OPS_WEBHOOK) — 알림 생략" >&2
    return 1
  fi
  # 가변 부분은 컨테이너 이름(영문·하이픈)·상태 단어·숫자뿐이라 따옴표가 섞이지 않는다.
  # 줄바꿈은 호출하는 쪽에서 \\n 으로 넣는다.
  printf '{"content":"%s"}' "$1" \
    | curl -fsS -X POST -H "Content-Type: application/json" -d @- "$webhook" >/dev/null
}

# 문제 목록을 한 줄에 하나씩 출력한다. 문제가 없으면 아무것도 출력하지 않는다.
# 형식: "<이름> <사유>"
check_all() {
  local c line status health count id prev_id prev_count
  for c in $CONTAINERS; do
    line=$(docker inspect -f \
      '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}} {{.Id}}' \
      "$c" 2>/dev/null) || { echo "$c 컨테이너가 없음"; continue; }
    read -r status health count id <<<"$line"

    if [ "$status" != "running" ]; then
      echo "$c 상태 $status"
    elif [ "$health" = "unhealthy" ]; then
      echo "$c unhealthy"
    fi

    # 재시작 횟수는 컨테이너가 새로 만들어지면(배포) 0 으로 돌아간다. 같은 컨테이너일 때만 비교한다.
    prev_id=""; prev_count=0
    if [ -f "$COUNTS_FILE" ]; then
      read -r prev_id prev_count < <(awk -v n="$c" '$1 == n { print $2, $3 }' "$COUNTS_FILE") || true
    fi
    if [ "$prev_id" = "$id" ] && [ "${count:-0}" -gt "${prev_count:-0}" ]; then
      echo "$c 재시작 $((count - prev_count))회"
    fi
  done
}

# 다음 실행이 비교할 재시작 횟수를 적어 둔다.
save_counts() {
  local c line
  : > "$COUNTS_FILE.tmp"
  for c in $CONTAINERS; do
    line=$(docker inspect -f '{{.Id}} {{.RestartCount}}' "$c" 2>/dev/null) || continue
    echo "$c $line" >> "$COUNTS_FILE.tmp"
  done
  mv "$COUNTS_FILE.tmp" "$COUNTS_FILE"
}

now=$(date +%s)

# Docker 데몬이 응답하지 않으면 아래 검사는 전부 "컨테이너가 없음"으로 나온다. 따로 알린다.
if ! timeout 20 docker info >/dev/null 2>&1; then
  problems="docker 데몬 응답 없음"
else
  problems=$(check_all)
  if [ -n "$problems" ]; then
    # 배포 중에는 컨테이너가 잠깐 사라지거나 내려가 있다. 45초 뒤 한 번 더 본다.
    # (재시작 횟수는 아직 저장하지 않았으므로 두 번째 확인에서도 늘어난 것으로 보인다.)
    sleep "${HEALTH_ALERT_RETRY_DELAY:-45}"
    problems=$(check_all)
  fi
  save_counts
fi

if [ -z "$problems" ]; then
  log "정상"
  if [ -f "$STATE_FILE" ]; then
    since=$(cut -d' ' -f1 "$STATE_FILE" 2>/dev/null || echo "$now")
    minutes=$(((now - since) / 60))
    send "✅ **NEXUS 컨테이너 정상** — 전부 떠 있고 unhealthy 가 없습니다 (약 ${minutes}분 만)" \
      && rm -f "$STATE_FILE"
  fi
  exit 0
fi

log "문제: $(echo "$problems" | tr '\n' ';')"

# 같은 문제면 쿨다운, 문제의 종류가 바뀌면 바로 알린다.
# 재시작 횟수("재시작 3회")는 매번 달라지므로 숫자를 지운 뒤 비교한다.
signature=$(echo "$problems" | sed 's/[0-9]\+회/N회/' | sort | cksum | cut -d' ' -f1)
since="$now"; last=0; last_sig=""
if [ -f "$STATE_FILE" ]; then
  read -r since last last_sig < "$STATE_FILE" || true
  since="${since:-$now}"; last="${last:-0}"
fi
if [ "$signature" = "$last_sig" ] && [ $((now - last)) -lt "$COOLDOWN_SECONDS" ]; then
  log "쿨다운 중 — 알림 생략"
  exit 0
fi

# 디스코드용 목록: "• `nexus-api` unhealthy"
list=""
first_name=""
while read -r name reason; do
  [ -z "$name" ] && continue
  [ -z "$first_name" ] && first_name="$name"
  list="${list}• \`${name}\` ${reason}\\n"
done <<<"$problems"

hint="확인: \`docker ps -a\`, \`docker logs --tail 50 ${first_name}\`"
[ "$first_name" = "docker" ] && hint="확인: \`systemctl status docker\`"

if send "🚨 **NEXUS 컨테이너 이상**\\n${list}${hint}\\n(알리기만 합니다 — 자동으로 재시작하지 않습니다)"; then
  echo "$since $now $signature" > "$STATE_FILE"
else
  echo "[health-alert] 알림 전송 실패" >&2
fi
