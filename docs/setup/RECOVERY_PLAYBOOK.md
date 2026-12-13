# 장애 대응 런북

사고 중에 읽는 문서다. 위에서부터 순서대로 따라간다.
구조 설명은 [OPERATIONS_RECOVERY.md](./OPERATIONS_RECOVERY.md)에 있고, 여기에는 명령만 둔다.

- 운영 호스트: WSL(Ubuntu-24.04), 프로젝트 경로 `/home/haru/projects/nexus`
- **이 호스트에서 절대 빌드하지 않는다.** `--build` / `docker build` 금지 — WSL OOM을 재유발한다.
- **`docker compose down` 금지.** 컨테이너를 지워 재부팅 자동 복구를 무력화한다.

```bash
cd /home/haru/projects/nexus
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.production"
```

---

## 1. 사이트가 502 — 1분 안에 할 일

```bash
docker ps --format 'table {{.Names}}\t{{.Status}}'   # 어디가 죽었는지
df -h /                                              # 디스크가 원인인가
free -h                                              # 메모리가 원인인가
```

`Status`가 `unhealthy`거나 목록에 없는 컨테이너를 찾는다. 헬스체크 경로:

| 컨테이너         | 헬스체크                           |
| ---------------- | ---------------------------------- |
| `nexus-nginx`    | `http://127.0.0.1/healthz`         |
| `nexus-web`      | `http://127.0.0.1:3000/healthz`    |
| `nexus-api`      | `http://127.0.0.1:4000/api/health` |
| `nexus-postgres` | `pg_isready`                       |
| `nexus-redis`    | `redis-cli ping`                   |

죽은 컨테이너만 되살린다 (전체 재시작보다 빠르고 안전하다):

```bash
$COMPOSE up -d --no-deps <service>        # web / api / nginx / postgres / redis / cloudflared
docker logs --tail 100 nexus-<service>    # 왜 죽었는지
```

nginx만 이상하면 설정부터 확인한다:

```bash
$COMPOSE exec -T nginx nginx -t && $COMPOSE exec -T nginx nginx -s reload
```

---

## 1-1. 사이트가 Cloudflare 1033

502와 다르다. 1033은 **Cloudflare 엣지에 등록된 터널 커넥션이 0개**라는 뜻이다.
오리진이 죽은 게 아니라 `cloudflared`가 안 떠 있는 것이다.

```bash
docker ps --filter name=nexus-cloudflared                     # 아예 없으면 그게 원인
docker logs --tail 50 nexus-cloudflared | grep -i "registered\|error"
uptime -s                                                      # 방금 재부팅됐나
```

`Registered tunnel connection`이 4줄 보이면 터널은 정상이다.

원인별 대응:

| 로그                            | 뜻                              | 대응                                              |
| ------------------------------- | ------------------------------- | ------------------------------------------------- |
| 아무것도 없음 / 컨테이너 없음   | 호스트가 죽었다 재부팅 중       | 90초 기다린다. `nexus.timer`가 올린다             |
| `lookup nginx ... no such host` | 터널은 떴는데 nginx가 아직 없다 | 30초 내 자동 해소. 안 되면 `$COMPOSE up -d nginx` |
| `connection refused`            | nginx는 떴는데 아직 listen 전   | 위와 동일                                         |
| `Serve tunnel error` 반복       | Cloudflare 쪽 연결 문제         | `$COMPOSE restart cloudflared`                    |

**재부팅이 원인이면 메모리부터 의심한다** — 3번 항목으로.
2026-09-16·09-20 두 번 다 이 경로였다(메모리 고갈 → VM 정지 → 재부팅 → 1033 약 5분).

```bash
# 어제/오늘 VM이 굳었던 흔적이 있는지
grep -c "page allocation failure" /var/log/syslog
grep -a "Free swap" /var/log/syslog | tail -3
```

---

## 2. 디스크가 찼을 때

`df -h /`가 90% 이상이면 배포도 자동으로 막힌다(CD의 디스크 게이트).

```bash
scripts/ops/nexus-cleanup.sh        # 이것만으로 대개 끝난다 (매일 04:00 cron 으로도 돈다)

# 더 급하면 직접:
docker system df                    # 무엇이 차지하는지 먼저 본다
docker image prune -a -f            # 안 쓰는 이미지 (실행 중 이미지는 보호됨)
docker builder prune -a -f          # 빌드 캐시
docker container prune -f           # 종료된 컨테이너
journalctl --vacuum-time=7d         # 시스템 로그 (sudo 필요)
```

cron 설치/확인은 `scripts/ops/install-cron.sh --show`.

---

## 2-1. DB·업로드 복원

백업 위치: `~/nexus-backups/` (daily = core 덤프·업로드, essential = R2 용 작은 덤프, weekly = full 덤프)

- `db-core-*.sql.gz` — **매일**. 외부 랭크 캐시·보관본(`riot_match_cache`·`riot_match_archives`·`known_puuids`) 데이터만 빠진 전체 DB. 평상시엔 이걸로 복원한다. 랭크 보관본까지 필요하면 최신 `db-full` 을 쓴다.
- `db-full-*.sql.gz` — **주 1회(일요일)**. 외부 매치 캐시까지 포함.
- `db-essential-*.sql.gz` — **매일, R2 오프사이트용**(2026-12-13~). core 에서 경기 테이블(`matches`·`match_participants` 등)을
  **내전 판 행만** 남긴 것(수 MB). 외부 랭크 전적은 빠진다. 로컬이 통째로 사라졌을 때의 최후 수단 —
  복원한 뒤 최신 `db-full` 이 더 쓸모 있으면 그걸로 복원하고, 그 뒤 며칠치 내전은 essential 에서 옮긴다.
  pg_dump 를 여러 번 불러 만든 것이라 한 스냅숏이 아니다(외래 키 하나가 실패할 수 있다).
- `uploads-*.tar.gz` — 업로드 볼륨(클랜 로고·배너 등)

```bash
# 0) 먼저 무엇을 복원할지 고른다
ls -lht ~/nexus-backups/daily ~/nexus-backups/weekly

# 1) 앱을 내려 쓰기를 멈춘다 (DB·redis 는 그대로 둔다)
docker compose -f docker-compose.prod.yml stop api web

# 2) DB 복원 — 덤프에 DROP 이 들어 있어 기존 객체를 지우고 덮어쓴다
gunzip -c ~/nexus-backups/daily/db-core-<STAMP>.sql.gz \
  | docker exec -i nexus-postgres psql -U nexus -d nexus

# 3) 업로드 복원
docker run --rm -v nexus_uploads_data:/data -i alpine \
  sh -c 'rm -rf /data/* && tar xzf - -C /data' < ~/nexus-backups/daily/uploads-<STAMP>.tar.gz

# 4) 올린다
docker compose -f docker-compose.prod.yml start api web
```

**되돌릴 수 없는 작업이다.** 확신이 없으면 먼저 임시 DB 로 복원해 내용을 확인한다:

```bash
docker exec nexus-postgres psql -U nexus -d postgres -c "CREATE DATABASE restore_check;"
gunzip -c <덤프> | docker exec -i nexus-postgres psql -U nexus -d restore_check
docker exec nexus-postgres psql -U nexus -d restore_check -c "SELECT count(*) FROM users;"
docker exec nexus-postgres psql -U nexus -d postgres -c "DROP DATABASE restore_check;"
```

이 절차는 2026-09-03 에 실제로 한 번 돌려 검증했다(임시 DB 복원 → 행 수 대조 일치).

### 복구 리허설 스크립트

위 확인을 운영 postgres 안이 아니라 **분리된 임시 컨테이너**에서 자동으로 한다
(`--network none`, 메모리·CPU 상한, 끝나면 컨테이너·볼륨 삭제). 운영 DB 에는 `count(*)` 만 보낸다.

```bash
scripts/ops/verify-backup-restore.sh             # 로컬 최신 core 덤프
scripts/ops/verify-backup-restore.sh --from-r2   # R2 최신 core 덤프를 내려받아 검증
```

gzip 무결성 → 복원 → 테이블별 행 수를 운영과 대조해 합격/불합격을 낸다.

### 호스트가 통째로 죽었을 때 — R2 에서 받기

`nexus-backup.sh` 는 `NEXUS_BACKUP_R2_REMOTE` 가 설정돼 있으면 매일 R2 백업 전용 버킷에도 올린다
(`copy --immutable` — 로컬이 비어도 R2 사본은 안 지워진다. 만료는 백업 스크립트가 R2 파일 날짜로 정한다 — essential 30일·weekly 28일, 최신 7개·4개는 날짜와 상관없이 남긴다).
자격증명은 GitHub Secret(`NEXUS_OPS_WEBHOOK`, `NEXUS_BACKUP_R2_ACCESS_KEY_ID`, `NEXUS_BACKUP_R2_SECRET_ACCESS_KEY`,
엔드포인트는 기존 `R2_ENDPOINT`/`R2_ACCOUNT_ID`)에 있고, CD 가 배포마다 `~/.config/nexus-ops.env` 를 새로 쓴다.
새 호스트에서는 셀프호스티드 러너를 등록하고 최근 CD 실행을 `gh run rerun` 하면 파일이 생긴다
(롤아웃이 실패해도 이 파일은 그 전 단계에서 써진다). 그다음:

```bash
set -a; . ~/.config/nexus-ops.env; set +a
```

```bash
# R2 에는 essential/(매일, 30일)·weekly/(일요일 full, 4주)만 있다. daily/(core)는 2026-12-13 부터 안 올린다
rclone --config /dev/null lsf nexusr2:nexus-db-backups/essential/      # 목록
rclone --config /dev/null copyto nexusr2:nexus-db-backups/essential/db-essential-<STAMP>.sql.gz ./restore.sql.gz
rclone --config /dev/null copyto nexusr2:nexus-db-backups/weekly/db-full-<STAMP>.sql.gz ./restore-full.sql.gz
```

받은 파일로 위 1)~4) 를 그대로 진행한다.

---

## 3. 메모리가 부족할 때

이 호스트에서 메모리 사고는 **두 가지 얼굴**로 온다. 둘을 구분해야 한다.

```bash
free -h
grep -c "oom-kill" /var/log/syslog                  # (A) 프로세스가 죽었나
grep -c "page allocation failure" /var/log/syslog   # (B) VM 이 굳었나
dmesg -T | grep -i 'killed process' | tail -20
systemctl status nexus-oom-alert.service            # OOM 감시 동작 여부
```

**(A) OOM-killer 발동** — `oom-kill` 이 잡힌다. sshd·tailscaled가 죽으면 원격 복구
경로 자체가 끊긴다. `nexus-oom-alert.service`가 Discord로 알려준다.

**(B) VM 정지** — `oom-kill` 은 **0건**인데 `page allocation failure` 와
`Free swap = 0kB` 가 찍힌다. 아무도 안 죽어서 커널이 고차수 할당조차 못 하는 상태다.
VM 전체가 굳었다 재부팅되고, 그동안 사이트는 1033을 띄운다.
**`nexus-oom-alert`는 `docker events`만 보므로 이 경우를 감지하지 못한다.**
2026-09-16·09-20 두 번 다 (B)였고, 범인은 운영 컨테이너가 아니라 로컬 `pnpm dev`였다.

지금 누가 먹고 있는지:

```bash
docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}'   # 컨테이너 (보통 700MB)
ps -eo pid,rss,etime,args --sort=-rss | head -10                     # 컨테이너 밖 (여기가 범인)
```

재발 방지책은 `scripts/dev-capped.sh`(dev 메모리 캡)와 `.wslconfig` memory=20GB다.
상세는 [OPERATIONS_RECOVERY.md](OPERATIONS_RECOVERY.md)의 "Local dev is not covered"
항목. **래퍼를 안 거친 dev 명령은 캡이 안 걸린다** — `pnpm dev` 대신 직접 친
`next dev`가 있으면 그것부터 죽인다.

swap이 없으면 [scripts/ops/setup-swap.sh](../../scripts/ops/setup-swap.sh)로 만든다
(`swapon --show`가 비어 있으면 없는 것).

---

## 4. 배포가 반영되지 않을 때

```bash
# 지금 어떤 이미지로 떠 있는지
docker inspect -f '{{.Config.Image}}' nexus-api nexus-web
grep '^IMAGE_TAG=' .env.production
```

- CI(이미지 빌드)가 실패하면 CD 자체가 돌지 않는다. GitHub Actions에서 **CI** 워크플로우를 먼저 본다.
- `DEPLOY_ALERT_DISCORD_WEBHOOK` 시크릿을 넣어두면 두 실패 모두 Discord로 온다.

---

## 5. 직전 배포로 롤백

```bash
# 되돌릴 커밋 SHA를 GitHub Actions 실행 목록에서 고른다
IMAGE_TAG=<sha> $COMPOSE pull api web
IMAGE_TAG=<sha> $COMPOSE up -d --no-build --no-deps api web

# 재부팅 후에도 그 버전으로 뜨게 고정
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=<sha>/" .env.production
```

마지막 줄을 빠뜨리면 재부팅 때 `nexus.service`가 깨진 버전으로 되돌린다.

---

## 5-1. 핫픽스가 급할 때 — 빌드를 타지 않는 길부터 본다

파이프라인은 푸시부터 반영까지 **약 11분**이다(CI 약 8.4 + CD 약 2.4).
빌드 병렬화 전에는 14분이었다. 한쪽 앱만 고쳤으면 9~10분, 문서만이면 6분대.
급할수록 "빨리 빌드"가 아니라 "빌드를 안 하는 방법"을 먼저 찾는다.

| 상황                         | 방법                            | 걸리는 시간 |
| ---------------------------- | ------------------------------- | ----------- |
| 방금 배포가 깨졌다           | **5번 롤백** — 이미지 재사용    | 30초~1분    |
| nginx 설정만 문제            | `nginx -t && nginx -s reload`   | 10초        |
| 환경변수/플래그로 끌 수 있다 | `.env.production` + `up -d api` | 1분 이내    |
| 진짜 새 코드가 필요하다      | 평소대로 푸시                   | 약 8분      |

핫픽스라 부르는 상황의 대부분은 첫 줄이다. 새 코드를 만들기 전에 되돌릴 수 있는지 먼저 본다.

**하지 말 것:**

- `docker cp`·`exec`로 컨테이너 직접 패치 — 다음 배포와 재부팅 복구(`nexus.service`가
  `IMAGE_TAG` 이미지로 올림) 때 조용히 사라진다. 고친 줄 알고 넘어갔다가 되돌아온다.
- 운영 호스트에서 빌드 — 빨라 보이지만 `mem_limit` 밖에서 3GB 힙을 써서
  3번 항목의 VM 정지를 재현한다.

---

## 6. SSH가 안 될 때

순서대로 시도한다.

1. **Tailscale**: 다른 기기에서 `tailscale status`로 호스트가 보이는지 확인
2. **Cloudflare Tunnel**: `cloudflared`만 살아 있으면 사이트는 502라도 응답한다 —
   터널 SSH 라우트는 아직 미설정(TODO Task 9)
3. **Windows 쪽**: WSL 워치독 로그
   `Get-Content "$env:APPDATA\CodexWslKeepAlive\wsl-watchdog.log" -Tail 40`
4. **물리 접근**: 위가 전부 안 되면 직접 재부팅. WSL 부팅 20초 뒤
   `nexus.timer` → `nexus.service`가 컨테이너를 복구한다.

---

## 7. 재부팅 후 컨테이너가 안 뜰 때

```bash
systemctl status nexus.service nexus.timer --no-pager -l
sudo systemctl start nexus.service
journalctl -u nexus.service -n 50 --no-pager
```

`nexus.service`는 `--no-build`로 `.env.production`의 `IMAGE_TAG` 로컬 이미지만 쓴다.
이미지가 없으면 뜨지 않으므로 `$COMPOSE pull` 후 다시 시작한다.

---

## 8. DB 스키마가 안 맞을 때

이 호스트에서 `pnpm db:push`나 dev compose를 **실행하지 않는다** — dev/prod가
프로젝트·네트워크·서비스명을 공유해 운영이 내려간다.

```bash
# entrypoint 의 migrate 명령을 그대로 쓴다 (Prisma 7: /app/prisma.config.ts 에서 스키마·DATABASE_URL 을 읽는다)
docker exec -i nexus-api ./docker-entrypoint.sh migrate
```

---

## 남아 있는 구멍

[TODO_server_reliability.md](../features/TODO_server_reliability.md) 기준:

- Task 6 tailscaled 행(hang) 대응 — systemd 는 `Restart=on-failure` 라 프로세스가 죽으면 살아나지만,
  응답 없이 매달린 경우는 감지하지 못한다
- Task 7 컨테이너 자가 복구 — healthcheck 는 5개 서비스에 있는데 unhealthy 를 보고 재시작해 줄 주체가 없다
- Task 9 Cloudflare Tunnel SSH 라우트 — Tailscale이 끊기면 아직 원격 복구 수단이 없다.
  cloudflared 가 `TUNNEL_TOKEN` 원격 관리형이라 이 저장소가 아니라 Cloudflare 대시보드에서 설정해야 한다
- Task 10 Wake-on-LAN — 호스트가 완전히 행 걸리면 물리 접근 외 방법이 없다
- Task 11 Discord ops 명령 — 봇만 살아 있을 때 컨테이너를 재시작할 수단
- **R2 업로드 버킷 보호** — DB 백업은 R2 백업 버킷으로 나가지만(2-1 참고), 사용자 업로드 원본이 있는
  공개 버킷 자체는 아직 버저닝·사본이 없다
