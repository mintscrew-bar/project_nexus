#!/usr/bin/env bash
#
# 월간 복구 리허설 (2026-12 전수 점검 O-M9)
#
# 왜 필요한가: verify-backup-restore.sh 는 있었지만 사람이 생각날 때만 돌렸다.
# 마지막 기록이 2026-09-03 한 번이고, 그 뒤 R2 에 올라가는 덤프의 형식이 바뀌었다(essential).
# "백업이 돌고 있다"와 "그 백업으로 되살릴 수 있다"는 다른 이야기다 — 달마다 실제로 복원해 본다.
#
# 하는 일:
#   1) R2 의 최신 essential 덤프를 내려받아 임시 postgres 에 복원 (집이 통째로 사라졌을 때의 경로)
#   2) 로컬의 최신 core 덤프를 임시 postgres 에 복원 (평소 복구에 쓰는 경로)
#   3) 둘의 결과를 디스코드로 알린다 — 합격이어도 알린다(조용하면 돌았는지 알 수 없다)
#
# 운영에 주는 부담: 임시 컨테이너는 메모리 2GB·CPU 2 상한에 네트워크 없이 뜨고, 끝나면 볼륨까지 지운다.
# 운영 DB 에는 테이블별 count(*) 만 보낸다. 새벽 백업(03:30)·정리(04:00) 뒤인 05:00 에 돈다.
#
# 설치: scripts/ops/install-cron.sh (매월 1일 05:00)
# 수동 실행: scripts/ops/restore-drill.sh            # 둘 다
#            scripts/ops/restore-drill.sh r2         # R2 essential 만
#            scripts/ops/restore-drill.sh local      # 로컬 core 만
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
[ -r "${NEXUS_OPS_ENV:-$HOME/.config/nexus-ops.env}" ] && . "${NEXUS_OPS_ENV:-$HOME/.config/nexus-ops.env}"

VERIFY="${NEXUS_RESTORE_VERIFY_BIN:-$SCRIPT_DIR/verify-backup-restore.sh}"
WEBHOOK="${NEXUS_OPS_WEBHOOK:-}"
# 복원본이 임시 볼륨에 풀린다. 디스크가 빠듯하면 리허설이 운영을 위협하므로 건너뛴다.
MIN_FREE_GB="${RESTORE_DRILL_MIN_FREE_GB:-15}"
STATE_FILE="${RESTORE_DRILL_STATE_FILE:-$HOME/.cache/nexus-restore-drill.last}"
mkdir -p "$(dirname "$STATE_FILE")"

log() { echo "[restore-drill] $*"; }

notify() {
  [ -z "$WEBHOOK" ] && { log "웹훅 미설정(NEXUS_OPS_WEBHOOK) — 알림 생략"; return 0; }
  # 결과 줄에는 파일 이름과 한글이 섞인다. 손으로 이스케이프하지 않고 JSON 으로 만든다.
  curl -fsS -X POST -H "Content-Type: application/json" -d @- "$WEBHOOK" >/dev/null 2>&1 <<JSON || log "알림 전송 실패"
{"content": $(printf '%s' "$1" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))')}
JSON
}

case "${1:-all}" in
  all)   MODES="r2 local" ;;
  r2)    MODES="r2" ;;
  local) MODES="local" ;;
  *) echo "사용: $0 [all|r2|local]" >&2; exit 2 ;;
esac

# 같은 시각에 두 번 돌면 임시 컨테이너 두 개가 메모리를 나눠 먹는다.
exec 9>"${STATE_FILE}.lock"
flock -n 9 || { log "이미 실행 중 — 건너뜀"; exit 0; }

FREE_GB=$(df --output=avail -BG / | tail -1 | tr -dc '0-9')
if [ "${FREE_GB:-0}" -lt "$MIN_FREE_GB" ]; then
  log "디스크 여유 ${FREE_GB}GB < ${MIN_FREE_GB}GB — 리허설을 건너뛴다"
  notify "⚠️ **NEXUS 복구 리허설 건너뜀** — 디스크 여유 ${FREE_GB}GB (기준 ${MIN_FREE_GB}GB). 정리 뒤 \`scripts/ops/restore-drill.sh\` 를 손으로 돌려 주세요."
  exit 1
fi

OUT=$(mktemp)
trap 'rm -f "$OUT"' EXIT
FAILED=0
SUMMARY=""

for mode in $MODES; do
  if [ "$mode" = "r2" ]; then
    label="R2 essential"; args=(--from-r2)
  else
    label="로컬 core"; args=()
  fi
  log "── $label 복원 시작"
  START=$(date +%s)
  "$VERIFY" "${args[@]}" > "$OUT" 2>&1
  rc=$?
  cat "$OUT"
  took=$(($(date +%s) - START))
  # 어떤 덤프였는지("대상: …")와 마지막 판정 줄을 요약에 싣는다.
  target=$(grep -m1 '대상:' "$OUT" | sed 's/.*대상: //' | sed 's#.*/##')
  verdict=$(grep '\[restore-test\]' "$OUT" | tail -1 | sed 's/^\[restore-test\] //')
  if [ "$rc" -eq 0 ]; then
    SUMMARY="${SUMMARY}• ${label}: ${verdict} (${took}초, \`${target:-?}\`)
"
  else
    FAILED=$((FAILED + 1))
    SUMMARY="${SUMMARY}• ${label}: ${verdict:-결과 없음} (${took}초, \`${target:-덤프를 찾지 못함}\`)
"
  fi
done

if [ "$FAILED" -eq 0 ]; then
  date +%s > "$STATE_FILE"
  notify "✅ **NEXUS 복구 리허설 합격** ($(date +%Y-%m-%d))
${SUMMARY}"
  log "합격"
  exit 0
fi

notify "🚨 **NEXUS 복구 리허설 불합격** ($(date +%Y-%m-%d)) — 지금 백업으로는 복구가 안 될 수 있습니다
${SUMMARY}로그: \`~/.local/state/nexus-ops/restore-drill.log\`"
log "불합격 ${FAILED}건"
exit 1
