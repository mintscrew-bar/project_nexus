#!/usr/bin/env bash
#
# DB·업로드 백업 (TODO_improvements Task 6)
#
# 왜 필요한가: Postgres 데이터와 사용자 업로드가 각각 도커 네임드 볼륨
# (nexus_postgres_data / nexus_uploads_data) 한 벌로만 존재한다. 볼륨이 깨지면 전손이다.
# 예전에는 배포 스크립트(scripts/deploy.sh, 삭제됨)가 배포 직전에 덤프를 떴는데,
# 배포가 GitHub Actions 로 넘어가면서 그 덤프가 없어졌다.
#
# 왜 2단계로 나누는가 (2026-09-03 실측):
#   DB 6.7GB 중 riot_match_cache 가 4.8GB 다. 폐기된 Lab 인제스트가 남긴 외부 매치
#   원본 JSON 이고, Riot 에서 다시 받을 수 있는 캐시다. 이걸 매일 뜨면 덤프 한 번에
#   500MB+ / 수 분이 걸려서 백업 자체를 안 돌리게 된다.
#   정작 대체 불가능한 데이터(유저 387, 클랜 10, 내전 매치 19, 채팅 1.8k)는 훨씬 작다.
#   → core(캐시 데이터 제외)를 매일, full(전체)을 주 1회.
#   core 에도 riot_match_cache 의 *스키마* 는 들어가므로 복원 후 테이블은 존재한다(비어 있을 뿐).
#
# 2026-11-04 추가 제외: core 가 하루 1GB(압축 전 5GB)로 커졌다. 대부분이 외부 랭크 데이터다.
#   riot_match_archives 3.7GB(13만 매치) — 랭크 원본 압축 보관본. 영구 보존 대상이지만 매일 뜰 필요는
#     없다. full(주간, R2 4주)에 들어가고, 사이 며칠치는 Riot 에서 다시 받을 수 있다.
#   known_puuids 0.1GB — 수집 대상 탐색 큐. 다시 쌓인다.
#   match_participants(1.4GB)는 못 뺀다 — 내전 기록이 같은 테이블에 있다.
#
# 설치: scripts/ops/install-cron.sh (sudo 불필요, 유저 crontab)
# 수동 실행: scripts/ops/nexus-backup.sh
# 복원 절차: docs/setup/RECOVERY_PLAYBOOK.md
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
[ -r "${NEXUS_OPS_ENV:-$HOME/.config/nexus-ops.env}" ] && . "${NEXUS_OPS_ENV:-$HOME/.config/nexus-ops.env}"

BACKUP_DIR="${NEXUS_BACKUP_DIR:-$HOME/nexus-backups}"
KEEP_DAILY="${NEXUS_BACKUP_KEEP_DAILY:-7}"   # core·essential 일간 보관 개수 — core 는 하루 0.5GB+ 라 7개(R2 에는 essential 만 30일)
KEEP_WEEKLY="${NEXUS_BACKUP_KEEP_WEEKLY:-3}"  # full 주간 보관 개수
# 매일 full 을 뜨고 싶으면 1 로 둔다 (덤프 시간·용량이 크게 늘어난다)
FULL_EVERY_RUN="${NEXUS_BACKUP_FULL_EVERY_RUN:-0}"
# 데이터를 빼는 테이블 — 스키마는 유지되고 행만 비운다
EXCLUDE_ARGS=(
  --exclude-table-data=riot_match_cache
  --exclude-table-data=riot_match_archives
  --exclude-table-data=known_puuids
)
WEBHOOK="${NEXUS_OPS_WEBHOOK:-}"
PG_CONTAINER="${NEXUS_PG_CONTAINER:-nexus-postgres}"
PG_USER="${POSTGRES_USER:-nexus}"
PG_DB="${POSTGRES_DB:-nexus}"

STAMP=$(date +%Y%m%d-%H%M%S)
DOW=$(date +%u) # 7 = 일요일
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly"

log() { echo "[nexus-backup] $*"; }
fail() { log "FAIL: $*"; FAILED="${FAILED:-}${FAILED:+, }$1"; }

notify() {
  [ -z "$WEBHOOK" ] && return 0
  curl -fsS -X POST -H "Content-Type: application/json" -d @- "$WEBHOOK" >/dev/null 2>&1 <<JSON || true
{"content": $(printf '%s' "$1" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))')}
JSON
}

START=$(date +%s)
log "=== 백업 시작 $STAMP ==="

# 1) Postgres 논리 덤프. --clean --if-exists 로 복원 시 기존 객체를 지우고 덮어쓴다.
#    파이프라인이라 pg_dump 가 죽어도 빈 gz 가 남아 성공처럼 보인다.
#    PIPESTATUS 와 크기 둘 다로 확인한다.
dump_db() {
  local out="$1" label="$2"; shift 2
  docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" --clean --if-exists "$@" 2>/dev/null \
    | gzip -9 > "$out"
  local rc=${PIPESTATUS[0]}
  local size; size=$(stat -c %s "$out" 2>/dev/null || echo 0)
  if [ "$rc" -ne 0 ] || [ "$size" -lt 1024 ]; then
    rm -f "$out"; fail "$label 덤프 실패(rc=$rc, ${size}B)"; return 1
  fi
  log "$label 덤프 완료 — $(du -h "$out" | cut -f1)"
}

# core — 매일. 대체 불가능한 데이터만.
DUMP="$BACKUP_DIR/daily/db-core-$STAMP.sql.gz"
dump_db "$DUMP" "core" "${EXCLUDE_ARGS[@]}"

# essential — 매일, R2 오프사이트용. 대체 불가능한 데이터만 담는 작은 덤프.
#   2026-12-13: R2 무료 한도(10GB)를 넘어 과금됐다(23.6GB). core 의 97% 가 match_participants
#   (외부 랭크 참가자 200만 행, 압축 전 2GB)라, core 를 30일치 올리면 그것만 13GB 다.
#   외부 랭크 기록은 주간 full 에 들어가고 Riot 에서 다시 받을 수 있다. 매일 오프사이트로
#   보낼 건 내전 기록뿐이라 matches 와 그 판에 딸린 테이블은 **내전 판(isInternal) 행만** 담는다.
#   나머지 테이블은 core 와 같다.
#
#   구성: 스키마(pre-data) → 데이터(경기 테이블 제외) → 경기 테이블의 내전 행 → 제약·인덱스(post-data)
#   제약을 데이터 뒤에 만드는 pg_dump 순서를 그대로 따르므로, 외래 키가 걸리는 시점엔 참조 행이 다 있다.
#   ⚠️ pg_dump 를 여러 번 부르므로 한 스냅숏이 아니다. 새벽 3시 반이라 사이에 바뀌는 행은
#   거의 없지만, 그 몇 초 사이에 생긴 행 때문에 복원 시 외래 키 하나가 실패할 수는 있다.
#   그래서 이것은 오프사이트 최후 수단이고, 평소 복원은 로컬 core(한 스냅숏)로 한다.
#
# 내전 판에 딸린 테이블과 행 고르기 조건 — 새 테이블이 matches 를 참조하면 여기에 더한다
#   (빠뜨리면 그 테이블의 외부 판 행이 외래 키 생성을 깨뜨려 복원이 실패한다 — 리허설에서 걸린다)
INTERNAL_MATCH_IDS='SELECT id FROM matches WHERE "isInternal"'
MATCH_TABLE_FILTERS=(
  "matches|\"isInternal\""
  "match_participants|\"matchId\" IN ($INTERNAL_MATCH_IDS)"
  "match_team_stats|\"matchId\" IN ($INTERNAL_MATCH_IDS)"
  "match_votes|\"matchId\" IN ($INTERNAL_MATCH_IDS)"
  "match_roster_snapshots|\"matchId\" IN ($INTERNAL_MATCH_IDS)"
  "match_draft_snapshots|\"matchId\" IN ($INTERNAL_MATCH_IDS)"
  "user_commendations|\"matchId\" IN ($INTERNAL_MATCH_IDS)"
  "commendation_sessions|\"matchId\" IN ($INTERNAL_MATCH_IDS)"
  "user_ratings|\"matchId\" IN ($INTERNAL_MATCH_IDS)"
  "user_reports|\"matchId\" IS NULL OR \"matchId\" IN ($INTERNAL_MATCH_IDS)"
)

dump_essential() {
  local out="$1" rc=0 size
  local data_excludes=("${EXCLUDE_ARGS[@]}") entry table cond
  for entry in "${MATCH_TABLE_FILTERS[@]}"; do
    data_excludes+=("--exclude-table-data=${entry%%|*}")
  done
  (
    docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" --clean --if-exists --section=pre-data || rc=1
    docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" --section=data "${data_excludes[@]}" || rc=1
    for entry in "${MATCH_TABLE_FILTERS[@]}"; do
      table="${entry%%|*}"; cond="${entry#*|}"
      # COPY 대상은 pre-data 가 방금 만든 같은 테이블이라 열 순서가 SELECT * 와 같다
      echo "COPY public.$table FROM stdin;"
      docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -qAt \
        -c "COPY (SELECT * FROM public.$table WHERE $cond) TO STDOUT" || rc=1
      echo '\.'
    done
    docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" --section=post-data || rc=1
    exit $rc
  ) 2>/dev/null | gzip -9 > "$out"
  rc=${PIPESTATUS[0]}
  size=$(stat -c %s "$out" 2>/dev/null || echo 0)
  if [ "$rc" -ne 0 ] || [ "$size" -lt 1024 ]; then
    rm -f "$out"; fail "essential 덤프 실패(rc=$rc, ${size}B)"; return 1
  fi
  log "essential 덤프 완료 — $(du -h "$out" | cut -f1)"
}

mkdir -p "$BACKUP_DIR/essential"
ESSENTIAL="$BACKUP_DIR/essential/db-essential-$STAMP.sql.gz"
dump_essential "$ESSENTIAL" || ESSENTIAL=""

# full — 주 1회(일요일) 또는 강제 설정 시. 외부 매치 캐시까지 포함.
FULLDUMP=""
if [ "$DOW" = "7" ] || [ "$FULL_EVERY_RUN" = "1" ]; then
  FULLDUMP="$BACKUP_DIR/weekly/db-full-$STAMP.sql.gz"
  dump_db "$FULLDUMP" "full" || FULLDUMP=""
fi

# 2) 업로드 볼륨.
#    ⚠️ 운영은 UPLOAD_DRIVER=r2 라서 실제 파일은 Cloudflare R2 에 있고 이 볼륨은 비어 있다.
#    (2026-09-03 확인: 0개 파일). 이 덤프는 UPLOAD_DRIVER=local 로 돌리는 환경용 폴백이고,
#    운영에서는 사실상 빈 tar 가 나온다 — **R2 버킷 백업은 이 스크립트가 다루지 않는다.**
#    R2 쪽 보호는 별도 결정이 필요하다(버킷 버저닝 또는 주기적 rclone 동기화).
UPLOADS="$BACKUP_DIR/daily/uploads-$STAMP.tar.gz"
if docker run --rm -v nexus_uploads_data:/data:ro alpine \
     tar czf - -C /data . > "$UPLOADS" 2>/dev/null; then
  log "업로드 백업 완료 — $(du -h "$UPLOADS" | cut -f1)"
else
  rm -f "$UPLOADS"; fail "업로드 백업 실패"
fi

# 3) 업로드도 일요일치는 주간 보관으로 하드링크(용량 추가 소모 없음)
if [ "$DOW" = "7" ] && [ -f "$UPLOADS" ]; then
  ln -f "$UPLOADS" "$BACKUP_DIR/weekly/$(basename "$UPLOADS")" 2>/dev/null || true
  log "업로드 주간 보관본 생성"
fi

# 4) 로테이션 — 오래된 것부터 지운다
rotate() {
  local dir="$1" pattern="$2" keep="$3"
  # shellcheck disable=SC2012
  ls -1t "$dir"/$pattern 2>/dev/null | tail -n "+$((keep + 1))" | while read -r old; do
    rm -f "$old" && log "삭제: $(basename "$old")"
  done
}
rotate "$BACKUP_DIR/daily"  "db-core-*.sql.gz"   "$KEEP_DAILY"
rotate "$BACKUP_DIR/daily"  "uploads-*.tar.gz"   "$KEEP_DAILY"
rotate "$BACKUP_DIR/essential" "db-essential-*.sql.gz" "$KEEP_DAILY"
rotate "$BACKUP_DIR/weekly" "db-full-*.sql.gz"   "$KEEP_WEEKLY"
rotate "$BACKUP_DIR/weekly" "uploads-*.tar.gz"   "$KEEP_WEEKLY"

# 5) 호스트 밖 사본 — 설정돼 있을 때만. 볼륨이 아니라 호스트가 통째로 죽는 경우 대비.
if [ -n "${NEXUS_BACKUP_RSYNC_TARGET:-}" ]; then
  if rsync -a --delete "$BACKUP_DIR/" "$NEXUS_BACKUP_RSYNC_TARGET/" 2>/dev/null; then
    log "외부 동기화 완료 → $NEXUS_BACKUP_RSYNC_TARGET"
  else
    fail "외부 동기화 실패"
  fi
fi

# 6) Cloudflare R2 오프사이트 사본 — NEXUS_BACKUP_R2_REMOTE 가 설정돼 있을 때만.
#
#    왜 sync 가 아니라 copy --immutable 인가:
#      sync 는 로컬과 똑같이 맞추므로, 로컬 백업 폴더가 실수(rm)나 디스크 손상으로
#      비면 다음 실행 때 R2 사본까지 같이 지운다. 오프사이트 사본은 로컬이 망가졌을
#      때 쓰려고 두는 것이라, 로컬 상태에 끌려가면 안 된다.
#      → 올리기만 하고, 이미 올라간 파일은 절대 덮어쓰지 않는다(--immutable).
#      → 오래된 사본 삭제는 로컬 상태가 아니라 R2 쪽 파일 날짜로만 정한다(아래 prune_r2).
#        버킷 수명주기 규칙은 백업 토큰으로 못 바꾼다(객체 권한만). 대시보드 규칙(weekly/ 90일)은
#        이보다 늦어서 그대로 둬도 해가 없다. 스크립트 쪽이 더 안전한 이유: 백업이 한동안 안 돌아도
#        최신 몇 개는 날짜와 상관없이 남긴다. 수명주기 규칙은 기한이 지나면 마지막 사본까지 지운다.
#
#    무엇을 올리나 (2026-12-13 변경 — R2 무료 한도 10GB 초과로 과금):
#      essential/(매일, 수 MB)와 weekly/(일요일 full, 1.5GB)만 올린다. daily/ 의 core 는 로컬에만 둔다.
#      core 는 외부 랭크 기록 때문에 하루 0.5GB+ 라 30일 보관하면 그것만 13GB 다.
#      예상 사용량: full 4주치 약 6GB + essential 30일치 수백 MB.
#
#    자격증명은 rclone 설정 파일 대신 nexus-ops.env 의 RCLONE_CONFIG_<리모트>_* 환경변수로
#    받는다. 백업 전용 비공개 버킷 + 그 버킷만 쓸 수 있는 토큰을 쓴다 — 업로드용 버킷은
#    공개 버킷이라 DB 덤프를 넣으면 안 된다.
#      예) NEXUS_BACKUP_R2_REMOTE=nexusr2:nexus-db-backups
#          RCLONE_CONFIG_NEXUSR2_TYPE=s3
#          RCLONE_CONFIG_NEXUSR2_PROVIDER=Cloudflare
#          RCLONE_CONFIG_NEXUSR2_ENDPOINT=https://<계정ID>.r2.cloudflarestorage.com
#          RCLONE_CONFIG_NEXUSR2_ACCESS_KEY_ID=...
#          RCLONE_CONFIG_NEXUSR2_SECRET_ACCESS_KEY=...
#          RCLONE_CONFIG_NEXUSR2_NO_CHECK_BUCKET=true   # 버킷 한정 토큰은 버킷 생성 권한이 없다
#
#    cron 의 PATH 에는 ~/.local/bin 이 없으므로 rclone 은 절대 경로로 부른다.
RCLONE_BIN="${NEXUS_RCLONE_BIN:-$HOME/.local/bin/rclone}"
# 설정 파일은 쓰지 않는다(전부 환경변수) — 없다는 NOTICE 가 매일 로그에 찍히지 않게 막아 둔다
RCLONE_ARGS=(--config /dev/null)
# R2 보관 기준 — 기한이 지났어도 최신 KEEP 개는 남긴다
R2_KEEP_ESSENTIAL="${NEXUS_BACKUP_R2_KEEP_ESSENTIAL:-7}"
R2_ESSENTIAL_DAYS="${NEXUS_BACKUP_R2_ESSENTIAL_DAYS:-30}"
R2_KEEP_WEEKLY="${NEXUS_BACKUP_R2_KEEP_WEEKLY:-4}"
R2_WEEKLY_DAYS="${NEXUS_BACKUP_R2_WEEKLY_DAYS:-28}"

# R2 의 <prefix>/ 에서 pattern 에 맞는 파일 중, 최신 keep 개를 뺀 나머지 가운데
# 파일 이름의 날짜(YYYYMMDD)가 days 일 이상 지난 것을 지운다(weekly 28일 → 최신 4주치만 남는다).
# 날짜는 업로드 시각이 아니라 이름에서 읽는다 — 다시 올린 파일도 원래 날짜로 판단한다.
prune_r2() {
  local prefix="$1" pattern="$2" keep="$3" days="$4" cutoff f d
  cutoff=$(date -d "-$days days" +%Y%m%d)
  while read -r f; do
    d=$(grep -oE '[0-9]{8}' <<< "$f" | head -1)
    [ -n "$d" ] && [ "$d" -le "$cutoff" ] || continue
    if "$RCLONE_BIN" "${RCLONE_ARGS[@]}" deletefile "$NEXUS_BACKUP_R2_REMOTE/$prefix/$f" 2>/dev/null; then
      log "R2 삭제: $prefix/$f"
    else
      fail "R2 삭제 실패($prefix/$f)"
    fi
  done < <("$RCLONE_BIN" "${RCLONE_ARGS[@]}" lsf "$NEXUS_BACKUP_R2_REMOTE/$prefix/" --files-only \
             --include "$pattern" 2>/dev/null | sort -r | tail -n "+$((keep + 1))")
}

if [ -n "${NEXUS_BACKUP_R2_REMOTE:-}" ]; then
  if [ ! -x "$RCLONE_BIN" ]; then
    fail "R2 업로드 실패(rclone 없음: $RCLONE_BIN)"
  elif "$RCLONE_BIN" "${RCLONE_ARGS[@]}" copy "$BACKUP_DIR/" "$NEXUS_BACKUP_R2_REMOTE/" \
         --filter '+ essential/**' --filter '+ weekly/**' --filter '- **' \
         --immutable --retries 3 --low-level-retries 10 --stats-log-level NOTICE 2>&1 \
         | grep -v 'NOTICE: *$' | sed 's/^/[nexus-backup] rclone: /'; [ "${PIPESTATUS[0]}" -eq 0 ]; then
    # 업로드가 "성공"했다는 것과 R2 에 온전한 파일이 있다는 것은 다르다.
    # 이번 회차에 만든 파일만 골라 R2 쪽 체크섬과 대조한다.
    # (멀티파트 업로드는 ETag 가 MD5 가 아니지만, rclone 이 업로드 때 MD5 를 메타데이터로
    #  남겨 두므로 check 가 비교할 수 있다)
    CHECK_LIST=$(mktemp)
    for f in "$ESSENTIAL" "$FULLDUMP"; do
      [ -n "$f" ] && [ -f "$f" ] && echo "${f#"$BACKUP_DIR"/}" >> "$CHECK_LIST"
    done
    if "$RCLONE_BIN" "${RCLONE_ARGS[@]}" check "$BACKUP_DIR/" "$NEXUS_BACKUP_R2_REMOTE/" \
         --one-way --files-from "$CHECK_LIST" >/dev/null 2>&1; then
      log "R2 업로드·체크섬 검증 완료 → $NEXUS_BACKUP_R2_REMOTE ($(wc -l < "$CHECK_LIST")개)"
      # 이번 회차 업로드가 확인됐을 때만 오래된 사본을 지운다
      prune_r2 essential "db-essential-*.sql.gz" "$R2_KEEP_ESSENTIAL" "$R2_ESSENTIAL_DAYS"
      prune_r2 weekly    "db-full-*.sql.gz"      "$R2_KEEP_WEEKLY"    "$R2_WEEKLY_DAYS"
      prune_r2 weekly    "uploads-*.tar.gz"      "$R2_KEEP_WEEKLY"    "$R2_WEEKLY_DAYS"
    else
      fail "R2 체크섬 불일치"
    fi
    rm -f "$CHECK_LIST"
  else
    fail "R2 업로드 실패"
  fi
fi

# 오프사이트 사본이 하나도 설정돼 있지 않으면 실패로 알린다.
# 예전에는 로그 한 줄만 남기고 성공으로 끝나서, 배포 Secret 이 빠져 R2 설정이 사라져도
# 매일 "성공"하면서 사본은 이 호스트의 디스크 하나에만 쌓였다(2026-12 전수 점검 O5).
# 일부러 로컬 사본만 두는 호스트는 NEXUS_BACKUP_OFFSITE_OPTIONAL=1 로 끈다.
if [ -z "${NEXUS_BACKUP_RSYNC_TARGET:-}" ] && [ -z "${NEXUS_BACKUP_R2_REMOTE:-}" ]; then
  if [ "${NEXUS_BACKUP_OFFSITE_OPTIONAL:-0}" = "1" ]; then
    log "오프사이트 사본 미설정 — 호스트 로컬 사본만 존재 (NEXUS_BACKUP_OFFSITE_OPTIONAL=1)"
  else
    fail "오프사이트 사본 미설정(R2·rsync 둘 다 없음) — 로컬 사본만 있어 디스크가 죽으면 함께 사라짐"
  fi
fi

ELAPSED=$(($(date +%s) - START))
TOTAL=$(du -sh "$BACKUP_DIR" 2>/dev/null | cut -f1)
log "=== 완료 (${ELAPSED}s) — 보관 총량 $TOTAL ==="

if [ -n "${FAILED:-}" ]; then
  notify "🔴 **NEXUS 백업 실패** — ${FAILED}"$'\n'"보관 총량: \`${TOTAL}\`"
  exit 1
fi
# 성공은 조용히 넘어간다. 매일 오는 성공 알림은 곧 무시하게 되고, 그러면 실패도 놓친다.
exit 0
