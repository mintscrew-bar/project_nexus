# Cloudflare Tunnel 운영 가이드

> 현재 운영 기준: FIREBAT F1(Ubuntu Server + docker-ce)에서 `docker-compose.prod.yml`을 실행하고,
> `cloudflared`가 `nginx:80`을 원점(origin)으로 바라보며 `labs-nexus.com`을 외부에 노출한다.
> 터널이 밖으로 나가는 연결만 쓰므로 공유기 포트포워딩은 없다.

## 사전 조건

- GitHub Actions CD가 서버의 `/home/haru/projects/nexus/.env.production`을 GitHub Secrets로 생성할 수 있어야 함
- Cloudflare Zero Trust Tunnel 생성 및 `CLOUDFLARE_TUNNEL_TOKEN` 발급 완료
- Cloudflare에서 운영 도메인(`labs-nexus.com` 등) DNS가 활성화되어 있어야 함
- 운영 서버에서 `docker compose -f docker-compose.prod.yml --env-file .env.production ps` 가 정상 동작해야 함

---

## 1. 도메인과 Tunnel 준비

1. Cloudflare 무료 가입: https://dash.cloudflare.com/sign-up
2. 우측 상단 **Add site** → 도메인 입력 → Free 플랜 선택
3. Cloudflare가 안내하는 nameserver 2개를 도메인 등록업체(가비아 등)에서 변경
4. 전파 대기 (보통 5분~수시간). Cloudflare 대시보드가 "Active" 표시될 때까지

---

## 2. Discord OAuth 콜백 URL 추가

Discord Developer Portal → 본인 앱 → OAuth2 → Redirects에 다음 두 URL 추가:

- `https://labs-nexus.com/api/auth/discord/callback` — 로그인
- `https://labs-nexus.com/api/discord/guild-link/callback` — 디스코드 서버 연동

(계정 추가 연동용 `/api/auth/discord/link/callback` 은 2026-12 에 없앴다. 등록돼 있으면 지워도 된다.)

(dev URL `http://localhost:3000/...`은 그대로 두고 추가만)

---

## 3. GitHub Secrets / `.env.production` 계약

CD 워크플로는 배포 시 `.env.production`을 매번 다시 생성한다. 따라서 운영에 필요한 값은 로컬 파일이 아니라 GitHub Secrets에 모두 있어야 한다.

최소 확인 항목:

- URL / 포트: `APP_URL`, `CORS_ORIGINS`, `NEXTAUTH_URL`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_UPLOADS_BASE_URL`, `WEB_HOST_PORT`, `API_HOST_PORT`, `API_BIND_HOST`
- 데이터/인증: `POSTGRES_*`, `DATABASE_URL`, `REDIS_URL`, `JWT_*`, `NEXTAUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `DATA_LOOKUP_HMAC_KEY`
- Riot / Discord: `RIOT_API_KEY`, `RIOT_REGION`, `RIOT_TOURNAMENT_PROVIDER_ID`, `RIOT_TOURNAMENT_ID`, `TOURNAMENT_API_ENABLED`, `DISCORD_*`
- 업로드 / 터널: `UPLOAD_DRIVER`, `UPLOAD_PUBLIC_BASE_URL`, `R2_*`, `CLOUDFLARE_TUNNEL_TOKEN`

예시 키 목록은 [`.env.example`](../../.env.example) 를 기준으로 유지한다.

---

## 4. 컨테이너 기동과 origin 구조

현재 운영 트래픽 경로는 다음과 같다.

`Cloudflare Tunnel -> cloudflared -> nginx:80 -> web:3000 / api:4000`

수동 확인 명령:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production ps
```

손으로 올릴 때는 **서비스 이름을 붙인다**(`up -d --no-deps nginx` 처럼). 이름 없는 `up -d` 는
`cloudflared`·`uptime-kuma` 까지 건드린다.

헬스 확인:

```bash
curl -f http://127.0.0.1:4000/api/health
curl -f https://labs-nexus.com/api/health
```

운영 배포는 GitHub Actions CD가 담당하며, 현재 워크플로는 `postgres/redis/uptime-kuma`를 보장한 뒤 `api -> web -> nginx -> cloudflared` 순으로 단계별 롤아웃한다.

---

## 5. Prisma 마이그레이션

API 컨테이너가 뜰 때마다 `prisma migrate deploy` 를 먼저 돌린다(entrypoint). 평소에는 손댈 것이 없다.

손으로 다시 돌려야 할 때:

```bash
docker exec -i nexus-api ./docker-entrypoint.sh migrate
```

(이미지 안에는 `packages/database` 경로가 없다. 예전 문서의 `cd packages/database && npx prisma ...` 는 동작하지 않는다.)

`No pending migrations to apply.` 가 보이면 최신이다.

---

## 6. Cloudflare Tunnel 설정

### 6-1. Tunnel 생성 (대시보드 방식 권장)

1. Cloudflare 대시보드 → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel**
2. 이름: `nexus-home` (자유)
3. 다음 화면에서 **Docker** 탭 선택 → 토큰 복사

### 6-2. cloudflared 컨테이너 띄우기

복사한 토큰을 GitHub Secrets의 `CLOUDFLARE_TUNNEL_TOKEN`과 운영 서버의 `.env.production`에 반영한 뒤 compose로 띄운다:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d cloudflared
```

확인:
```bash
docker logs -f nexus-cloudflared
```
"Connection ... registered" 메시지 4개 정도 보이면 정상.

> 현재 compose에서는 `cloudflared`가 항상 포함되며, origin은 `web:3000`이 아니라 `nginx:80`이다.

### 6-3. Public Hostname 등록

Cloudflare 대시보드 → 만든 Tunnel → **Public Hostnames** → **Add a public hostname**

| 필드 | 값 |
|---|---|
| Subdomain | (비움 = apex) 또는 `www` |
| Domain | `labs-nexus.com` |
| Service Type | `HTTP` |
| URL | `nginx:80` (compose 네트워크 내부 호스트명) |

저장.

---

## 7. Smoke Test

브라우저에서 `https://labs-nexus.com` 접속.

체크리스트:
- [ ] 메인 페이지 로딩 (HTTPS 자물쇠 표시)
- [ ] Discord 로그인
- [ ] Riot 연동
- [ ] 방 만들기 / 입장
- [ ] WebSocket 연결 (방 채팅)
- [ ] 종료된 내전 전적 조회

---

## 8. 운영 시 주의

- **절전 없음**: Ubuntu Server 는 기본으로 절전하지 않는다. 바꾸지 않는다.
- **재부팅 시 자동 시작**: `docker.service` 가 켜지고(`systemctl is-enabled docker`), 컨테이너는
  `restart: unless-stopped` 로 다시 올라온다. 정전 대비로 BIOS 의 "AC 전원 복구 시 켜짐"을 켜 둔다.
- **같은 토큰으로 두 곳에서 붙지 않는다**: 옛 서버의 `cloudflared` 가 살아 있으면 요청이 두 곳으로 나뉜다.
  서버를 옮기면 옛 쪽 컨테이너를 내린다.
- **Redis 메모리 설정**: 호스트에 `vm.overcommit_memory=1` 적용 권장
- **백업**: `scripts/ops/nexus-backup.sh` 가 매일 03:30 cron 으로 돈다(설치는 `scripts/ops/install-cron.sh`).
  복원은 [RECOVERY_PLAYBOOK.md](./RECOVERY_PLAYBOOK.md) 2-1.

---

## 9. 트러블슈팅

| 증상 | 원인 | 조치 |
|---|---|---|
| `web` 컨테이너에서 `NEXT_PUBLIC_API_URL`이 빈 값 | 이미지 빌드 때 값이 안 들어갔다 | GitHub Secrets 를 확인하고 CI 를 다시 돌린다(서버에서 빌드하지 않는다) |
| Discord 로그인 시 redirect_uri 오류 | Developer Portal에 운영 콜백 URL 미등록 | 2단계 다시 확인 |
| 502 Bad Gateway | `nginx` upstream(`api` 또는 `web`)이 아직 준비되지 않음 | `docker compose ps`, `docker logs nexus-api`, `docker logs nexus-web` 확인 |
| Tunnel 연결 끊김 | `cloudflared` 재기동 또는 이미지 변경 | `docker logs nexus-cloudflared` 와 Public Hostname origin(`nginx:80`) 확인 |
| WebSocket 끊김 | Cloudflare WebSocket 비활성 | Network → WebSockets ON 확인 |
| 터널 530 + `cloudflared` 로그에 이름 조회 실패(`lookup ... i/o timeout`) | 컨테이너 DNS 가 막혔다 | compose 의 `x-dns`(1.1.1.1·8.8.8.8)가 서비스에 걸려 있는지 확인. `scripts/ops/dns-alert.sh` 가 5분마다 본다 |
| Cloudflare 1033 | 터널 커넥션이 0개 — `cloudflared` 가 안 떠 있다 | [RECOVERY_PLAYBOOK.md](./RECOVERY_PLAYBOOK.md) 1-1 |
