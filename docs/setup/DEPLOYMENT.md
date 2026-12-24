# Production Deployment

운영 배포는 GitHub Actions 가 한다: `main` 푸시 → CI(lint·build·test·이미지 빌드, GHCR 에 올림) →
CD(F1 의 셀프호스티드 러너 `nexus-f1` 이 이미지를 받아 `api → web → nginx → cloudflared` 순으로 교체).
아래는 그 과정이 기대는 것과, 손으로 해야 할 때의 명령이다.

- 배포 순서: 이미 더 새 커밋이 배포돼 있으면 CD 는 건너뛴다(`scripts/deploy/deploy-order.sh`).
- 실패: 롤아웃이 실패하면 `api`·`web` 을 직전 이미지로 되돌린다(`scripts/deploy/rollback.sh`).
  DB 마이그레이션은 되돌리지 않는다.
- 사고 대응은 [RECOVERY_PLAYBOOK.md](./RECOVERY_PLAYBOOK.md).

## 1. Environment

`.env.production` 은 **손으로 만들지 않는다.** CD 가 배포마다 GitHub Secrets 로 새로 쓴다
(`/home/haru/projects/nexus/.env.production`). 값을 바꾸려면 Secret 을 바꾸고 배포를 다시 돌린다 —
서버의 파일을 직접 고치면 다음 배포에서 사라진다. 운영 스크립트용 `~/.config/nexus-ops.env` 도 같다.

필요한 키 목록은 [`.env.example`](../../.env.example) 이 기준이다. 새 키를 추가하면
`.env.example`, GitHub Secret, `deploy.yml` 의 "`.env.production` 생성" 단계 세 곳을 함께 고친다.

비밀값 생성:

```bash
openssl rand -base64 32
```

## 2. Validate Compose

```bash
pnpm compose:prod:config
```

실제 비밀값 없이 구성만 확인할 때:

```bash
NEXUS_ENV_FILE=.env.example docker compose --env-file .env.example -f docker-compose.prod.yml config
```

## 3. Start (손으로 올릴 때)

평소에는 CD 가 한다. 아래는 복구 때 쓴다.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml pull api web
docker compose --env-file .env.production -f docker-compose.prod.yml \
  up -d postgres redis api web nginx
```

- Always name the services. A bare `up -d` also starts `cloudflared` and `uptime-kuma`.
- Do not pass `--build` on the production host: images are built by CI and pulled from GHCR.
  (`pnpm compose:prod:up` did both and was removed, together with `compose:prod:down`.)
- Do not use `down` for routine recovery — restart the one service instead.

The API image runs `prisma migrate deploy` before starting. Production must not use `prisma db push`.

### Data backfills

One-off data backfills are **not** part of container startup — a failing backfill
must not block the API from booting, and re-scanning every table on each restart
is wasted work. Run them explicitly when needed:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml \
  run --rm api backfill
```

`backfill-balance-scores` also recomputes stored scores when
`BALANCE_SCORE_VERSION` changes, so run the command above after deploying a
balance-formula version bump.

The entrypoint accepts `serve` (default), `migrate`, and `backfill`.

## 4. Check Health

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
curl http://localhost:4000/api/health
```

## 5. Logs

```bash
pnpm compose:prod:logs:api
pnpm compose:prod:logs:web
```

## Notes

- PostgreSQL and Redis are not exposed to the host in the production compose file.
- Put Nginx/Caddy/Cloudflare Tunnel in front of `web:3000` for HTTPS.
- Keep `RIOT_MATCH_CACHE_CLEANUP_ENABLED=false` until ranked/normal/aram recompute no longer depends on raw Riot match cache.
- Backups: `scripts/ops/nexus-backup.sh` runs daily from cron (core dump locally, essential + weekly full to R2).
  Before a risky migration, run it once by hand and check the result.
