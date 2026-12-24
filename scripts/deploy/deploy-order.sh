#!/usr/bin/env bash
# 배포 순서 확인 — 지금 배포하려는 커밋이 이미 배포된 커밋보다 "옛것"이면 건너뛴다.
#
# 배포(CD)는 CI 가 끝난 순서대로 돈다. 커밋 A·B 를 잇달아 올렸는데 B 의 CI 가 먼저 끝나면
# B 가 배포된 뒤 A 가 덮어써, 운영이 한 단계 옛 버전에 머문다. 둘 다 초록색이라 알림도 없다
# (2026-12 전수 점검 O-M6).
#
# 왜 `concurrency` 가 아니라 이 확인인가:
# - 러너가 한 대라 배포 잡은 어차피 한 번에 하나만 돈다. 문제는 겹침이 아니라 순서다.
# - `concurrency` 그룹은 대기 중인 실행을 하나만 남기는데, 남는 것은 "커밋이 새로운 쪽"이
#   아니라 "나중에 도착한 쪽"이다. 순서가 뒤집힌 바로 그 경우에 새 커밋 쪽이 취소된다.
#
# 사용: deploy-order.sh <배포할 커밋 SHA> <.env.production 경로>
# 출력(GITHUB_OUTPUT 형식, 표준 출력):
#   prev_tag=<직전에 배포된 SHA 또는 빈 값>
#   proceed=true|false
# 판단할 수 없으면(기록 없음·이력에서 못 찾음) 배포한다 — 막는 쪽으로 틀리지 않는다.
set -euo pipefail

THIS_SHA="${1:?배포할 커밋 SHA 가 필요하다}"
ENV_FILE="${2:?env 파일 경로가 필요하다}"

PREV=""
if [ -f "$ENV_FILE" ]; then
  PREV=$(grep -m1 '^IMAGE_TAG=' "$ENV_FILE" | cut -d= -f2- | tr -d '[:space:]' || true)
fi
# 커밋 SHA 모양이 아니면(latest, 빈 값 등) 비교도 되돌리기도 할 수 없다
if ! printf '%s' "$PREV" | grep -Eq '^[0-9a-f]{40}$'; then
  PREV=""
fi
echo "prev_tag=$PREV"

if [ -z "$PREV" ]; then
  echo "직전 배포 기록이 없어 그대로 배포한다" >&2
  echo "proceed=true"
  exit 0
fi
if [ "$PREV" = "$THIS_SHA" ]; then
  echo "같은 커밋을 다시 배포한다(재실행)" >&2
  echo "proceed=true"
  exit 0
fi

# 체크아웃은 얕다(배포할 커밋의 이력만 있다). 배포된 커밋 쪽 이력을 조금 받아 온다.
# 못 받아도(지워진 커밋·네트워크) 아래 비교가 "조상 아님"으로 끝나 배포로 간다.
git fetch --quiet --depth=100 origin "$PREV" 2>/dev/null || true

# 배포할 커밋이 배포된 커밋의 조상이면 = 이미 더 새 커밋이 배포돼 있다
if git merge-base --is-ancestor "$THIS_SHA" "$PREV" 2>/dev/null; then
  echo "이미 더 새 커밋(${PREV:0:7})이 배포돼 있어 ${THIS_SHA:0:7} 은 건너뛴다" >&2
  echo "proceed=false"
  exit 0
fi

echo "직전 배포 ${PREV:0:7} → 이번 ${THIS_SHA:0:7}" >&2
echo "proceed=true"
