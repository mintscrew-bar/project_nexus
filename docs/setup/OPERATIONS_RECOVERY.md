# 운영 호스트 구조와 복구

운영 서버가 어떻게 구성돼 있고, 죽었을 때 무엇이 되살리는지를 설명한다.
사고 중에 칠 명령은 [RECOVERY_PLAYBOOK.md](./RECOVERY_PLAYBOOK.md)에 있다.

2026-12-18 에 운영을 회사 PC(Windows + WSL)에서 집의 미니PC 로 옮겼다. 이 문서는 지금 구성(F1) 기준이고,
옛 구성에서 배운 것은 맨 아래 [부록](#부록-옛-회사-pcwsl에서-배운-것)에 남겼다.

## 운영 호스트

| 항목        | 값                                                                                                             |
| ----------- | -------------------------------------------------------------------------------------------------------------- |
| 기기        | FIREBAT F1 미니PC — 라이젠 7 H 255, 메모리 24GB, NVMe 512GB **한 개**                                          |
| OS          | Ubuntu Server (GUI 없음), 사용자 `haru`                                                                        |
| 호스트 이름 | `nexus-f1` (Tailscale 이름도 같다)                                                                             |
| 운영 클론   | `/home/haru/projects/nexus` — compose 의 기준 폴더, cron 이 스크립트를 읽는 곳                                 |
| 환경 파일   | `/home/haru/projects/nexus/.env.production`, `~/.config/nexus-ops.env` — 둘 다 배포가 GitHub Secrets 로 만든다 |
| 배포 러너   | GitHub Actions 셀프호스티드 러너, 이름·라벨 모두 `nexus-f1`, `~/actions-runner`                                |
| 외부 연결   | Cloudflare Tunnel(`cloudflared` 컨테이너). 공유기 포트포워딩 없음                                              |
| 원격 접속   | Tailscale SSH 만. 주소는 공개 저장소에 적지 않는다                                                             |

없는 것: 두 번째 디스크, UPS, 원격 전원 제어. 디스크가 죽거나 정전이 길어지면 사람이 가야 한다.

### F1 은 운영 전용이다

개발은 다른 PC 에서 한다(운영자 결정 2026-12-24). F1 에서는 아래를 하지 않는다.

- `pnpm dev`, `pnpm db:push`, `pnpm install` — 저장소는 compose 파일과 스크립트를 두는 곳일 뿐이다
- `docker build`, `docker compose ... up --build` — 이미지는 CI 가 만들고 GHCR 에서 받는다
- `docker-compose.dev.yml` — 프로젝트 이름은 `nexus-dev` 로 갈라 놓았지만 메모리를 운영과 나눠 쓴다
- `docker compose down` — 컨테이너를 지워 재부팅 자동 복구를 무력화한다. 서비스 하나만 다시 올린다
- 서비스 이름 없는 `docker compose up -d` — `cloudflared` 와 `uptime-kuma` 까지 건드린다

## 복구 계층

한 겹이다.

1. `docker.service` 가 부팅 때 뜬다(`systemctl is-enabled docker` → `enabled`).
2. 모든 서비스가 `restart: unless-stopped` 라 Docker 가 기존 컨테이너를 그대로 다시 올린다.

확인:

```bash
systemctl is-enabled docker
docker ps -a --format 'table {{.Names}}\t{{.Status}}'
```

`unless-stopped` 는 **사람이 `stop` 한 컨테이너는 부팅 뒤에도 올리지 않는다.** 작업하느라 멈춘 것은 잊지 말고 `start` 한다.

### `nexus.service`·`nexus.timer` 는 F1 에 설치하지 않았다

옛 구성에서는 부팅 20초 뒤 `docker compose up -d --no-build` 를 한 번 더 돌리는 systemd 유닛을 썼다.
F1 에서는 Docker 재시작 정책만으로 올라오고, 유닛을 그대로 설치하면 부팅 때 nginx 가 재생성되면서
`TimeoutStartSec=60` 안에 api·web 이 준비되지 않아 끊길 수 있다(2026-12 전수 점검 O-M3).
유닛 파일(`systemd/`)은 저장소에 남아 있지만 `scripts/install-nexus-systemd.sh` 를 돌리지 않는다 —
이 스크립트는 타이머까지 함께 켠다.

### 재부팅 뒤 손으로 확인할 것

- **디스코드 봇.** 정전 뒤에는 F1 이 공유기·모뎀보다 먼저 올라온다. 봇 로그인이 그때 한 번 실패하면
  다시 시도하지 않는다(O-M4, 미수정). 사이트와 헬스체크는 정상이라 조용히 지나간다.
  `docker logs nexus-api 2>&1 | grep -i "discord bot"` 에 `initialization failed` 가 있으면
  `docker restart nexus-api` 한다.
- **터널.** `docker logs --tail 20 nexus-cloudflared` 에 `Registered tunnel connection` 4줄.

## 계획된 재부팅

커널 업데이트 등으로 재부팅할 때:

```bash
docker ps --format 'table {{.Names}}\t{{.Status}}'   # 전부 Up 인지 먼저 본다
sudo reboot
```

1~2분 뒤 다시 접속해 위 "복구 계층"의 확인 명령과 공개 주소(`curl -fsS https://<도메인>/api/health`)를 본다.
진행 중인 내전이 있으면 끝난 뒤에 한다 — 경매·드래프트 상태는 재시작 뒤 복구되지만 수십 초 끊긴다.

## 손으로 한 호스트 설정

배포가 만들어 주지 않는 것들이다. 서버를 다시 깔면 빠진다.
새 서버에 올리는 순서는 런북의 [새 서버에 올리기](./RECOVERY_PLAYBOOK.md#2-2-새-서버에-올리기)에 있다.

| 설정                        | 어떻게                                                                                                   | 왜                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| BIOS 전원 복구              | BIOS 의 "AC 전원 복구 시 켜짐"(Restore on AC Power Loss → Power On)                                      | 정전이 끝나면 사람 없이 켜져야 한다                                                         |
| 시간대                      | `sudo timedatectl set-timezone Asia/Seoul`                                                               | cron 시각(백업 03:30, 정리 04:00)과 백업 파일 이름의 날짜                                   |
| Tailscale                   | 설치 뒤 관리 콘솔에서 이 기기의 **키 만료 끔**(Disable key expiry)                                       | 켜 두면 몇 달 뒤 원격 접속이 조용히 끊긴다                                                  |
| Docker                      | Docker 공식 저장소의 `docker-ce`. `haru` 를 `docker` 그룹에                                              | Docker Desktop·snap 판이 아니다                                                             |
| 러너                        | `~/actions-runner` 에서 등록 → `sudo ./svc.sh install haru && sudo ./svc.sh start`. 라벨 `nexus-f1` 추가 | 서비스로 깔아야 재부팅 뒤에도 돈다. 라벨이 없으면 배포가 "Waiting for a runner" 에서 멈춘다 |
| rclone                      | 공식 배포판. `rclone version` 으로 확인                                                                  | R2 오프사이트 백업. 배포판 꾸러미가 낡으면 업로드가 실패한다                                |
| cron                        | `scripts/ops/install-cron.sh` (확인은 `--show`)                                                          | 백업·정리·디스크 경고·DNS 경고. crontab 줄이 바뀐 배포 뒤에도 한 번 돌린다                  |
| GHCR 로그인(손으로 받을 때) | `docker login ghcr.io` — `read:packages` 권한의 개인 토큰                                                | 배포는 매번 자체 토큰으로 로그인한다. 손으로 `pull` 할 때만 필요                            |
| Uptime Kuma                 | [MONITORING.md](./MONITORING.md) 의 모니터 6개와 디스코드 알림                                           | 볼륨에만 들어 있어 새 서버에는 없다                                                         |

## 자원 가드레일

운영 compose 는 서비스마다 메모리·스왑·CPU·PID 상한을 둔다. 컨테이너 하나가 호스트 메모리를 다 먹지 못하게 한다.

- `nexus-web`: 2GB, 컨테이너 스왑 없음, CPU 2, PID 256
- `nexus-api`: 1.5GB, 컨테이너 스왑 없음, CPU 2, PID 256
- `nexus-postgres`: 1GB, 컨테이너 스왑 없음, CPU 1.5, PID 256
- 나머지 사이드카: 128~512MB

상한의 합은 약 5.7GB, 평소 실사용은 700MB 안팎이다. 24GB 호스트에서는 여유가 크다 —
그래서 F1 의 메모리 사고는 운영 컨테이너가 아니라 **컨테이너 밖에서 돌린 것**(빌드, 개발 서버)에서 온다.
위 "운영 전용" 규칙이 그 때문이다.

`web`·`api` 의 헬스체크는 `node -e` 가 아니라 `wget` 이다. 되돌리지 않는다 — 메모리가 모자랄 때
헬스체크마다 Node 프로세스를 띄우면 상황이 더 나빠진다(2026-08-06 사고).

### 빌드는 이 상한 밖이다

`mem_limit` 은 **실행 중인 컨테이너**에만 걸린다. `docker build` 에는 걸리지 않고, 웹 빌드는 힙 3GB 로 돈다.

- 운영 호스트에서 `--build`·`docker build` 를 쓰지 않는다.
- 손으로 다시 올릴 때도 받은 이미지만 쓴다:
  `IMAGE_TAG=<sha> docker compose -f docker-compose.prod.yml --env-file .env.production up -d --no-build --no-deps api web`
- `docker-compose.prod.yml` 의 `build:` 는 개발 PC 용 예비 경로다. 경고 주석이 달려 있다.

### OOM 알림은 F1 에 아직 설치하지 않았다

`nexus-oom-alert.service` 는 `docker events --filter event=oom` 을 지켜보다 컨테이너가 OOM 으로 죽으면
디스코드 OPERATION 채널로 알린다. 상한을 넘은 컨테이너는 죽고 `unless-stopped` 가 다시 올리므로,
이 감시가 없으면 재시작이 반복돼도 아무도 모른다.

`install-nexus-systemd.sh` 는 위의 타이머까지 켜므로 쓰지 않고, 이 유닛만 설치한다:

```bash
cd /home/haru/projects/nexus
sudo install -m 0644 systemd/nexus-oom-alert.service /etc/systemd/system/nexus-oom-alert.service
sudo systemctl daemon-reload
sudo systemctl enable --now nexus-oom-alert.service
scripts/oom-alert.sh --test        # 디스코드에 시험 알림이 오는지
```

- 감시 스크립트: `scripts/oom-alert.sh` (배포가 운영 클론에 최신으로 맞춘다)
- 봇 토큰과 OPERATION 채널 ID 를 `.env.production` 에서 읽는다
- 이 감시는 `docker events` 만 본다. 호스트 전체가 굳는 경우(아래 부록의 VM 정지 같은)는 잡지 못한다 —
  그때는 F1 밖에서 도는 `외부 감시` 워크플로가 알린다([MONITORING.md](./MONITORING.md))

## 개발 PC 의 개발 서버 상한

운영과 무관하지만 같은 사고에서 나온 규칙이라 여기 둔다. **F1 이 아니라 개발 PC 이야기다.**

`pnpm dev` 는 컨테이너 밖, 곧 모든 상한 밖에서 돈다. `next dev` 하나가 30분 안에 2GB 에 이른다.
옛 회사 PC 에서는 운영과 개발이 한 VM 을 같이 써서 이것이 두 번 사이트를 내렸다(부록).
운영을 F1 로 옮긴 지금도 개발 PC 를 지키려고 규칙을 유지한다.

**개발 서버 하나, 포트 하나.** `scripts/dev-server.sh` 가 개발 서버를 systemd 사용자 서비스
(`nexus-dev.service`)로, 고정 포트 **3010** 에 띄운다. 유닛이 하나라 두 번째 인스턴스가 구조적으로 막히고,
포트가 하나라 "껐다고 생각한" 프로세스가 남지 않는다.

```bash
pnpm dev          # 켜기 (이미 켜져 있으면 아무 일도 안 한다)
pnpm dev:status   # 켜짐/꺼짐, PID, 메모리와 상한, 포트를 누가 쥐고 있는지
pnpm dev:stop     # 끄기 (--force 는 포트를 쥔 다른 프로세스도 정리)
pnpm dev:logs     # journalctl --user -u nexus-dev
```

포트를 늘리지 않는다. 바꿔야 하면 `scripts/dev-server.sh` 의 `DEV_PORT` 한 줄을 고친다.

**상한.** 위 서비스와 `scripts/dev-capped.sh`(일회성 명령용 래퍼)가 같은 값을 쓴다.
계산은 `scripts/dev-mem-limits.sh` 한 곳에 있다.

- 상한 = 전체 메모리 − 7GB, 2~12GB 사이로 자른다
- 스왑은 0 — 스왑이 메모리 문제를 "굳은 기기"로 바꾼다. 빨리 실패하는 편이 낫다
- `NEXUS_DEV_MEM_MAX=8G pnpm dev` 로 덮어쓴다. `dev-capped.sh` 는 `NEXUS_DEV_NO_CAP=1` 도 받는다
- `cd apps/web && pnpm dev` 처럼 직접 친 명령은 **상한이 걸리지 않는다.** `scripts/dev-capped.sh <명령>` 으로 감싼다

## 부록: 옛 회사 PC(WSL)에서 배운 것

2026-12-18 까지 운영은 회사 PC(라이젠 7 5700X3D, 32GB, Windows + WSL2 Ubuntu-24.04)에서 돌았다.
복구가 두 겹(Windows 가 WSL 을 살려 두고, WSL 의 systemd 가 컨테이너를 올림)이었고 개발도 같은 VM 에서 했다.
Windows 워치독·`.wslconfig`·작업 스케줄러에 관한 절차는 F1 에 해당하지 않아 지웠다
(필요하면 이 파일의 git 이력에 있다). 지금도 유효한 교훈만 남긴다.

| 언제       | 무슨 일                                                                | 남은 규칙                                   |
| ---------- | ---------------------------------------------------------------------- | ------------------------------------------- |
| 2026-08-06 | WSL OOM. 헬스체크가 Node 프로세스를 계속 띄워 악화                     | 컨테이너별 상한, 헬스체크는 `wget`          |
| 2026-08-06 | 컨테이너 빌드가 `.turbo/` 를 root 소유로 남겨 넉 달간 캐시가 안 먹었다 | 빌드가 느리면 소유자부터 본다(아래)         |
| 2026-09-16 | 개발 서버가 메모리를 다 써 VM 이 굳음 → 재부팅                         | 개발 서버 상한, 포트 하나                   |
| 2026-09-20 | 같은 증상. 사이트가 약 5분간 Cloudflare 1033                           | 〃                                          |
| 2026-09-21 | Windows 워치독이 죽어 있었다 — 자동 실행 항목은 있는데 프로세스가 없음 | "있다고 적힌 감시"는 실제로 도는지 확인한다 |

09-16·09-20 에는 OOM killer 가 **돌지 않았다.** `oom-kill` 기록이 0건이고, 아무것도 죽지 않아 커널이
큰 연속 메모리를 내주지 못한 채 VM 전체가 멈췄다. 컨테이너 OOM 만 보는 감시로는 이런 정지를 알 수 없다.

개발 PC 에서 빌드가 느릴 때:

```bash
find . -maxdepth 2 \( -name .turbo -o -name .next -o -name dist -o -name node_modules \) ! -user "$USER"
sudo chown -R "$USER:$USER" <경로>
```
