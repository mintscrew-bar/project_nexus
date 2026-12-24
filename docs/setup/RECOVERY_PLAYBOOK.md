# 장애 대응 런북

사고 중에 읽는 문서다. 위에서부터 순서대로 따라간다.
구조 설명은 [OPERATIONS_RECOVERY.md](./OPERATIONS_RECOVERY.md)에 있고, 여기에는 명령만 둔다.

- 운영 호스트: FIREBAT F1 미니PC(Ubuntu Server, 호스트 이름 `nexus-f1`), 프로젝트 경로 `/home/haru/projects/nexus`
- 접속: Tailscale 로 `ssh haru@nexus-f1`
- **이 호스트에서 절대 빌드하지 않는다.** `--build` / `docker build` 금지 — 컨테이너 메모리 상한 밖에서 돈다.
- **`docker compose down` 금지.** 컨테이너를 지워 재부팅 자동 복구를 무력화한다.
- **서비스 이름 없는 `up -d` 금지.** `cloudflared`·`uptime-kuma` 까지 건드린다.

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
| 아무것도 없음 / 컨테이너 없음   | 호스트가 죽었다 재부팅 중       | 90초 기다린다. Docker 재시작 정책이 올린다        |
| `lookup nginx ... no such host` | 터널은 떴는데 nginx가 아직 없다 | 30초 내 자동 해소. 안 되면 `$COMPOSE up -d nginx` |
| `connection refused`            | nginx는 떴는데 아직 listen 전   | 위와 동일                                         |
| `Serve tunnel error` 반복       | Cloudflare 쪽 연결 문제         | `$COMPOSE restart cloudflared`                    |

**F1 이 재부팅됐다면 정전·회선이 1순위다.** 집에는 UPS 가 없다.

```bash
uptime -s                                   # 언제 다시 켜졌나
last -x reboot shutdown | head -5           # 정상 종료였나(shutdown 기록이 없으면 전원이 끊긴 것)
journalctl -b -1 -n 30 --no-pager           # 직전 부팅의 마지막 로그
```

정전 뒤에는 F1 이 공유기·모뎀보다 먼저 올라온다. 사이트가 돌아와도 **디스코드 봇이 죽어 있을 수 있다** —
부팅 때 로그인이 한 번 실패하면 다시 시도하지 않는다:

```bash
docker logs nexus-api 2>&1 | grep -i "discord bot" | tail -3
# "initialization failed" 가 마지막이면
docker restart nexus-api
```

전원 문제가 아닌데 재부팅됐다면 메모리를 본다 — 3번 항목으로.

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
scripts/ops/verify-backup-restore.sh --from-r2   # R2 최신 essential 덤프를 내려받아 검증
scripts/ops/restore-drill.sh                     # 위 둘을 차례로 돌리고 결과를 디스코드로 (cron: 매월 1일 05:00)
```

gzip 무결성 → 복원 → 테이블별 행 수를 운영과 대조해 합격/불합격을 낸다.

### R2 에서 백업 받기

`nexus-backup.sh` 는 `NEXUS_BACKUP_R2_REMOTE` 가 설정돼 있으면 매일 R2 백업 전용 버킷에도 올린다
(`copy --immutable` — 로컬이 비어도 R2 사본은 안 지워진다. 만료는 백업 스크립트가 R2 파일 날짜로 정한다 — essential 30일·weekly 28일, 최신 7개·4개는 날짜와 상관없이 남긴다).
자격증명은 GitHub Secret(`NEXUS_OPS_WEBHOOK`, `NEXUS_BACKUP_R2_ACCESS_KEY_ID`, `NEXUS_BACKUP_R2_SECRET_ACCESS_KEY`,
엔드포인트는 기존 `R2_ENDPOINT`/`R2_ACCOUNT_ID`)에 있고, CD 가 배포마다 `~/.config/nexus-ops.env` 를 새로 쓴다.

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

## 2-2. 새 서버에 올리기

F1 이 통째로 죽었거나(디스크 고장 등) 다른 기기로 옮길 때다. 2026-12-18 이전에서 실제로 필요했던 것을 순서대로 적었다.
설정 하나하나의 이유는 [OPERATIONS_RECOVERY.md](./OPERATIONS_RECOVERY.md)의 "손으로 한 호스트 설정"에 있다.

**순서가 중요하다.** 배포를 먼저 돌리면 `cloudflared` 까지 올라가 **빈 DB 인 사이트가 공개된다.**
그 사이에 누가 가입하면 복원할 때 덮어써진다. 아래 4)에서 배포가 끝나자마자 터널을 내린다.

```bash
# 1) 기본 — Ubuntu Server 설치 때 사용자 이름은 haru (경로가 /home/haru 로 박혀 있다)
#    BIOS: AC 전원 복구 시 켜짐
sudo timedatectl set-timezone Asia/Seoul

# 2) 원격 접속 — Tailscale 설치·로그인 뒤 관리 콘솔에서 이 기기의 "키 만료 끔"
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up

# 3) Docker(공식 저장소의 docker-ce)와 저장소
#    https://docs.docker.com/engine/install/ubuntu/ 의 apt 저장소 방식으로 설치한 뒤
sudo usermod -aG docker haru          # 다시 로그인해야 적용된다
mkdir -p ~/projects && git clone https://github.com/mintscrew-bar/project_nexus.git ~/projects/nexus
#    rclone 도 여기서 설치한다(공식 배포판). `rclone version` 으로 확인
```

```bash
# 4) 러너 등록 → 배포 한 번
#    GitHub → Settings → Actions → Runners → New self-hosted runner 의 안내대로 ~/actions-runner 에 받고
#    ./config.sh 로 등록한다. 러너 이름 nexus-f1, 라벨에 nexus-f1 추가(없으면 배포가 러너를 못 찾는다).
cd ~/actions-runner && sudo ./svc.sh install haru && sudo ./svc.sh start
#    그다음 GitHub Actions 에서 가장 최근 CD 실행을 "Re-run all jobs".
#    배포가 .env.production·nexus-ops.env 를 만들고 컨테이너를 올린다.

# 5) 배포가 끝나자마자 — 공개를 막고 쓰기를 멈춘다
cd ~/projects/nexus
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.production"
$COMPOSE stop cloudflared api web
```

```bash
# 6) 복원 — 위 "R2 에서 백업 받기"로 파일을 받아 2-1 의 2)(DB)를 한다.
#    최신 weekly(full)를 먼저 복원하고, 그 뒤 며칠치 내전은 essential 에서 옮기는 것이 기본이다.
#    업로드 파일은 R2 공개 버킷에 원본이 있어 따로 복원하지 않는다(UPLOAD_DRIVER=r2 일 때).

# 7) 확인하고 연다
$COMPOSE start api
docker exec nexus-postgres psql -U nexus -d nexus -c "SELECT count(*) FROM users;"
curl -fsS http://127.0.0.1:4000/api/health
$COMPOSE start web cloudflared
docker logs --tail 20 nexus-cloudflared | grep -c "Registered tunnel connection"   # 4
```

```bash
# 8) 나머지
scripts/ops/install-cron.sh           # 백업·정리·디스크·DNS cron
scripts/ops/install-cron.sh --show
#    Uptime Kuma 모니터와 알림 다시 등록(MONITORING.md),
#    OOM 알림 유닛·디스크 감시(smartd) 설치(OPERATIONS_RECOVERY.md 의 "호스트 감시")
#    옛 기기가 살아 있으면 그쪽 러너 등록을 GitHub 에서 지우고 cloudflared 를 내린다 —
#    같은 터널 토큰으로 두 곳이 붙으면 요청이 나뉘어 간다.
```

옛 호스트가 살아 있는 **이전**이라면 5)~7) 대신 옛 쪽에서 `api`·`web` 을 내리고 덤프를 떠 옮긴 뒤
행 수를 대조한다(2026-12-18 에는 주간 full 을 복원하고 행 수가 일치하는 것을 확인했다).

---

## 3. 메모리가 부족할 때

F1 은 24GB 이고 운영 컨테이너의 상한 합이 약 5.7GB(평소 700MB)라, 메모리가 모자라면
**컨테이너 밖에서 뭔가 돌고 있는 것**이다 — 누가 빌드나 개발 서버를 돌렸는지부터 본다.

```bash
free -h
docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}'   # 컨테이너
ps -eo pid,rss,etime,args --sort=-rss | head -10                     # 컨테이너 밖 (여기가 범인)
```

`next dev`·`node`·`docker build` 가 보이면 그것을 끝낸다. F1 은 운영 전용이다
([OPERATIONS_RECOVERY.md](OPERATIONS_RECOVERY.md)의 "F1 은 운영 전용이다").

사고가 이미 지나갔다면 흔적을 본다. 얼굴이 두 가지다.

```bash
journalctl -k --since "-2 days" | grep -ci "out of memory"            # (A) 프로세스가 죽었나
journalctl -k --since "-2 days" | grep -ci "page allocation failure"  # (B) 호스트가 굳었나
journalctl -k --since "-2 days" | grep -i "killed process" | tail -20
systemctl status nexus-oom-alert.service --no-pager                   # OOM 감시(설치했다면)
```

**(A) OOM killer 발동** — 무언가 죽었다. sshd·tailscaled 가 죽으면 원격 복구 경로가 끊긴다.
컨테이너가 상한을 넘어 죽은 것이면 `unless-stopped` 가 다시 올린다. `nexus-oom-alert.service` 를
설치해 두었으면 디스코드로 온다(F1 에는 아직 설치하지 않았다 — 설치 방법은 OPERATIONS_RECOVERY.md).

**(B) 호스트 정지** — 죽은 프로세스는 없는데 `page allocation failure` 가 찍히고 호스트 전체가 굳었다가
재부팅된다. 옛 회사 PC 에서 2026-09-16·09-20 두 번 이랬고 범인은 개발 서버였다.
컨테이너 OOM 만 보는 감시로는 알 수 없다 — F1 밖에서 도는 `외부 감시` 워크플로가 알린다.

스왑은 `swapon --show` 로 확인한다. 비어 있으면 [scripts/ops/setup-swap.sh](../../scripts/ops/setup-swap.sh)로 만든다.

---

## 4. 배포가 반영되지 않을 때

```bash
# 지금 어떤 이미지로 떠 있는지
docker inspect -f '{{.Config.Image}}' nexus-api nexus-web
grep '^IMAGE_TAG=' .env.production
```

- CI(이미지 빌드)가 실패하면 CD 자체가 돌지 않는다. GitHub Actions에서 **CI** 워크플로우를 먼저 본다.
- `DEPLOY_ALERT_DISCORD_WEBHOOK` 시크릿을 넣어두면 두 실패 모두 Discord로 온다.
- CD 가 **`Waiting for a runner`** 에서 멈춰 있으면 F1 의 러너가 꺼졌거나 러너에 `nexus-f1` 라벨이 없는 것이다.
  GitHub → Settings → Actions → Runners 에서 상태(Idle)와 Labels 를 본다. F1 에서는
  `cd ~/actions-runner && sudo ./svc.sh status`. (2026-12-24 에 라벨이 빠져 배포가 1시간 대기했다.)
- CD 가 초록색인데 반영이 안 됐으면 `배포 순서 확인` 단계의 로그를 본다. 이미 더 새 커밋이 배포돼 있으면
  그 실행은 아무것도 하지 않고 성공으로 끝난다.

---

## 5. 직전 배포로 롤백

**배포 도중 실패한 경우는 자동이다.** 롤아웃이 실패·취소되면 CD 가 `api`·`web` 을 직전에 배포된
이미지로 되돌리고 `IMAGE_TAG` 도 맞춘다(`scripts/deploy/rollback.sh`). 디스코드 실패 알림에
되돌리기 결과가 함께 온다. 실패한 배포는 이미지를 지우지 않으므로 되돌릴 이미지는 로컬에 있다.

배포는 성공했는데 버그가 있어 되돌릴 때는 손으로 한다:

```bash
# 되돌릴 커밋 SHA(40자)를 GitHub Actions 실행 목록에서 고른다.
# 성공한 배포는 옛 이미지를 지우므로 GHCR 에서 다시 받는다(docker login ghcr.io 필요).
IMAGE_TAG=<sha> $COMPOSE pull api web
IMAGE_TAG=<sha> $COMPOSE up -d --no-build --no-deps api web

# 재부팅·다음 배포의 순서 확인이 이 값을 본다 — 반드시 맞춘다
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=<sha>/" .env.production
```

- 마지막 줄을 빠뜨려도 지금 떠 있는 컨테이너는 그대로지만, 손으로 `up` 을 다시 치면 깨진 버전이 올라온다.
- **DB 마이그레이션은 되돌려지지 않는다**(자동·수동 모두). 칼럼 추가는 옛 코드와 함께 돌지만,
  칼럼 삭제·이름 변경이 들어간 배포를 되돌렸다면 옛 코드가 깨질 수 있다. 그때는 되돌리지 말고 고쳐서 다시 배포한다.
- 되돌린 뒤 같은 버그가 든 커밋을 다시 배포하지 않게, main 에서 그 커밋을 되돌리는(revert) 커밋을 올린다.
  CD 는 "이미 더 새 커밋이 배포돼 있으면 건너뛴다"(`scripts/deploy/deploy-order.sh`)이므로
  옛 커밋의 CD 를 다시 돌려서는 되돌릴 수 없다.

---

## 5-1. 핫픽스가 급할 때 — 빌드를 타지 않는 길부터 본다

파이프라인은 푸시부터 반영까지 **약 11분**이다(CI 약 8.4 + CD 약 2.4).
빌드 병렬화 전에는 14분이었다. 한쪽 앱만 고쳤으면 9~10분, 문서만이면 6분대.
급할수록 "빨리 빌드"가 아니라 "빌드를 안 하는 방법"을 먼저 찾는다.

| 상황                         | 방법                              | 걸리는 시간 |
| ---------------------------- | --------------------------------- | ----------- |
| 방금 배포가 깨졌다           | **5번 롤백** — 이미지를 받아 교체 | 1~3분       |
| nginx 설정만 문제            | `nginx -t && nginx -s reload`     | 10초        |
| 환경변수/플래그로 끌 수 있다 | `.env.production` + `up -d api`   | 1분 이내    |
| 진짜 새 코드가 필요하다      | 평소대로 푸시                     | 약 8분      |

핫픽스라 부르는 상황의 대부분은 첫 줄이다. 새 코드를 만들기 전에 되돌릴 수 있는지 먼저 본다.

**하지 말 것:**

- `docker cp`·`exec`로 컨테이너 직접 패치 — 다음 배포에서 컨테이너가 새로 만들어지며 조용히 사라진다.
  고친 줄 알고 넘어갔다가 되돌아온다.
- 운영 호스트에서 빌드 — 빨라 보이지만 `mem_limit` 밖에서 3GB 힙을 쓴다(3번 항목).

---

## 6. SSH가 안 될 때

순서대로 시도한다.

1. **Tailscale**: 다른 기기에서 `tailscale status` 로 `nexus-f1` 이 보이는지, `tailscale ping nexus-f1` 이 되는지.
   `offline` 이면 F1 이 꺼졌거나 집 회선이 끊긴 것이다. 관리 콘솔에서 키가 만료됐는지도 본다.
2. **사이트는 살아 있나**: 공개 주소가 응답하면 F1 과 회선은 정상이고 `tailscaled` 나 `sshd` 만 문제다.
   둘 다 죽었으면 정전·회선이다.
3. **집 LAN**: 집에 있는 다른 기기에서 F1 의 사설 주소로 `ssh haru@<사설 주소>`(공유기 관리 화면의 기기 목록에서 확인).
4. **모니터·키보드**: 위가 전부 안 되면 직접 연결해 본다. 굳어 있으면 전원 버튼을 길게 눌러 껐다 켠다.
   부팅되면 Docker 재시작 정책이 컨테이너를 올린다.

Cloudflare Tunnel 을 통한 SSH 는 아직 설정하지 않았다(아래 "남아 있는 구멍").

---

## 7. 재부팅 후 컨테이너가 안 뜰 때

```bash
systemctl status docker --no-pager -l                     # Docker 자체가 떴나
systemctl is-enabled docker                               # enabled 여야 한다
docker ps -a --format 'table {{.Names}}\t{{.Status}}'     # Exited 인 것을 찾는다
```

- `Exited` 인 컨테이너는 `$COMPOSE up -d --no-build --no-deps <service>` 로 올리고 `docker logs --tail 100 nexus-<service>` 를 본다.
- 재부팅 전에 사람이 `stop` 한 컨테이너는 `unless-stopped` 라 저절로 올라오지 않는다. `$COMPOSE start <service>`.
- 이미지가 없다고 나오면(`.env.production` 의 `IMAGE_TAG` 이미지가 로컬에 없음) `docker login ghcr.io` 뒤
  `$COMPOSE pull api web` 하고 다시 올린다.
- `nexus.service`·`nexus.timer` 는 F1 에 설치하지 않았다. `systemctl status nexus.service` 가 "not found" 인 것이 정상이다.

---

## 8. DB 스키마가 안 맞을 때

이 호스트에서 `pnpm db:push`나 dev compose를 **실행하지 않는다.** F1 은 운영 전용이고,
`db push` 는 마이그레이션 기록 없이 운영 스키마를 바꾼다. (예전에는 dev/prod 가 프로젝트 이름까지 같아
dev compose 를 치면 운영 컨테이너가 갈아 끼워졌다. 지금은 `nexus-dev`·`nexus` 로 갈라 놓았다.)

```bash
# entrypoint 의 migrate 명령을 그대로 쓴다 (Prisma 7: /app/prisma.config.ts 에서 스키마·DATABASE_URL 을 읽는다)
docker exec -i nexus-api ./docker-entrypoint.sh migrate
```

---

## 남아 있는 구멍

2026-12 전수 점검 기준이다. 자세한 배경은 [TODO_server_reliability.md](../features/TODO_server_reliability.md).

- **단일 디스크** — 운영 DB 와 로컬 백업(`~/nexus-backups`)이 같은 NVMe 에 있다. 디스크가 죽으면
  R2 의 essential(매일)과 최대 6일 전 full 만 남는다. 평소 복원에 쓰는 core 는 로컬에만 있다
- **UPS 없음** — 정전이면 꺼진다. BIOS 설정으로 다시 켜지지만 디스코드 봇은 손으로 확인해야 한다(1-1)
- **호스트 감시가 절반만 설치돼 있다** — 컨테이너 꺼짐·unhealthy·재시작은 `container-health-alert.sh`(cron)가
  알린다. 컨테이너 OOM 알림과 NVMe SMART 는 스크립트만 있고 F1 에 설치하지 않았다
  ([OPERATIONS_RECOVERY.md](OPERATIONS_RECOVERY.md)의 "호스트 감시"). unhealthy 는 알리기만 하고 재시작하지 않는다
- **복구 리허설은 월 1회 자동** — `restore-drill.sh` 가 매월 1일 R2 essential 과 로컬 core 를 임시 DB 에
  복원하고 결과를 알린다. 주간 full 은 크기 때문에 리허설에 넣지 않았다(2026-12-18 이전 때 실제로 복원해 본 것이 마지막)
- **옛 회사 PC 정리** — postgres·redis 가 아직 돌고 `.env.production`(터널 토큰 포함)과 DB 볼륨이 남아 있다
- **Tailscale 이 끊기면 원격 수단이 없다** — Cloudflare Tunnel SSH 라우트 미설정. cloudflared 가
  `TUNNEL_TOKEN` 원격 관리형이라 이 저장소가 아니라 Cloudflare 대시보드에서 설정해야 한다
- **원격 전원 제어 없음** — 호스트가 완전히 굳으면 사람이 가야 한다(Wake-on-LAN·스마트 플러그 없음)
- **tailscaled 가 매달리는 경우** — systemd 는 프로세스가 죽으면 살리지만 응답 없이 매달린 것은 모른다
- **R2 업로드 버킷 보호** — DB 백업은 R2 백업 버킷으로 나가지만(2-1 참고), 사용자 업로드 원본이 있는
  공개 버킷 자체는 아직 버저닝·사본이 없다
