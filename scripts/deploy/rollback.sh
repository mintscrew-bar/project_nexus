#!/usr/bin/env bash
# 롤아웃이 실패했을 때 api·web 을 직전에 배포된 이미지로 되돌린다.
#
# 예전에는 자동 되돌리기가 없었다. 새 컨테이너가 healthy 가 안 돼 배포가 실패해도 정리
# 단계가 직전 정상 이미지를 지웠고(`image prune -a`), .env.production 의 IMAGE_TAG 는 이미
# 새 값이라 재부팅 복구(systemd)도 실패한 버전을 띄웠다. 손으로 되돌리려면 GHCR 에서
# 다시 받는 것부터 시작해야 했다(2026-12 전수 점검 O-M5).
#
# 되돌리는 것: api·web 이미지와 .env.production 의 IMAGE_TAG.
# 되돌리지 않는 것:
# - DB 마이그레이션 — 새 api 가 뜨면서 이미 적용했다. 칼럼 추가 같은 변경은 옛 코드와
#   함께 돌지만, 칼럼 삭제·이름 변경이 들어간 배포였다면 옛 코드가 깨질 수 있다.
# - nginx·compose 설정 — 이미 새 파일로 바뀌어 있다.
#
# 사용: rollback.sh <되돌릴 SHA> <.env.production 경로> <운영 클론 경로> [tag-only]
#
# tag-only: 컨테이너는 건드리지 않고 IMAGE_TAG 기록만 되돌린다. 롤아웃에 들어가기 전에
# (이미지 pull 등에서) 멈춘 경우다 — 운영 컨테이너는 직전 버전 그대로인데 env 파일은 이미
# 새 SHA 로 쓰여 있어, 그대로 두면 재부팅 복구가 받지도 못한 이미지를 띄우려 한다.
set -euo pipefail

PREV_TAG="${1:?되돌릴 SHA 가 필요하다}"
ENV_FILE="${2:?env 파일 경로가 필요하다}"
OPS_CLONE="${3:?운영 클론 경로가 필요하다}"
MODE="${4:-full}"

if ! printf '%s' "$PREV_TAG" | grep -Eq '^[0-9a-f]{40}$'; then
  echo "::error::되돌릴 태그가 커밋 SHA 모양이 아니다: $PREV_TAG"
  exit 1
fi

# compose 는 셸 환경변수를 env 파일보다 먼저 본다. 잡의 IMAGE_TAG(새 커밋)를 덮어써야 한다.
export IMAGE_TAG="$PREV_TAG"
COMPOSE=(docker compose --project-directory "$OPS_CLONE" -f "$OPS_CLONE/docker-compose.prod.yml" --env-file "$ENV_FILE")

wait_for_health() {
  local container="$1" timeout="${2:-180}" elapsed=0 status
  while [ "$elapsed" -lt "$timeout" ]; do
    status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || true)
    if [ "$status" = "healthy" ] || [ "$status" = "running" ]; then
      echo "$container is $status"
      return 0
    fi
    sleep "${ROLLBACK_POLL_SECONDS:-2}"
    elapsed=$((elapsed + 2))
  done
  echo "::error::$container 가 ${timeout}초 안에 healthy 가 되지 않았다(되돌리기)"
  return 1
}

# 재부팅 복구(systemd)도 되돌린 버전을 띄우도록 기록부터 바꾼다.
# 임시 파일에 쓴 뒤 mv — 도중에 끊겨도 반쪽짜리 env 파일이 남지 않는다.
if [ ! -f "$ENV_FILE" ]; then
  echo "::error::env 파일이 없다: $ENV_FILE"
  exit 1
fi
TMP=$(mktemp "$ENV_FILE.XXXXXX")
chmod 600 "$TMP"
sed "s|^IMAGE_TAG=.*|IMAGE_TAG=$PREV_TAG|" "$ENV_FILE" > "$TMP"
mv -f "$TMP" "$ENV_FILE"

if [ "$MODE" = "tag-only" ]; then
  echo "배포 기록(IMAGE_TAG)을 ${PREV_TAG:0:7} 로 되돌렸다 — 컨테이너는 건드리지 않았다"
  exit 0
fi

echo "직전 버전 ${PREV_TAG:0:7} 으로 되돌린다"

# 직전 이미지는 정리 단계가 남겨 두므로 보통 로컬에 있다. 없으면 compose 가 GHCR 에서 받는다.
"${COMPOSE[@]}" up -d --no-deps api
wait_for_health nexus-api 180

"${COMPOSE[@]}" up -d --no-deps web
wait_for_health nexus-web 180

echo "되돌리기 완료: api·web = ${PREV_TAG:0:7}"
