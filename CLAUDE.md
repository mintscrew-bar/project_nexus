# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Development Commands

```bash
# Package manager: pnpm (v10), Node >= 24
pnpm dev              # 개발 서버 켜기 — 포트 3010 고정, 메모리 상한 적용
pnpm dev:stop         # 끄기
pnpm dev:status       # 켜짐/꺼짐, PID, 메모리, 포트 점유 확인
pnpm dev:logs         # 로그 (journalctl)
pnpm build            # Build all workspaces
pnpm lint             # Lint all workspaces
pnpm test             # Run all tests (Jest)
pnpm format           # Prettier format entire project
pnpm clean            # Clean all build outputs + node_modules

# Database (PostgreSQL via Prisma)
pnpm db:generate      # Generate Prisma client after schema changes
pnpm db:push          # Push schema to DB (preferred over migrate dev)
pnpm db:studio        # Open Prisma Studio GUI on :5555

# Per-app commands
cd apps/api && pnpm test      # Jest tests for API

# Infrastructure (Docker)
docker compose -f docker-compose.dev.yml up -d postgres redis   # Start PostgreSQL + Redis
```

- 서비스 이름(`postgres redis`)을 빼면 dev api·web 컨테이너까지 뜬다.
- **운영 호스트(F1)에서는 dev compose 를 띄우지 않는다.** 프로젝트 이름은 `nexus-dev`(dev)·`nexus-local`(기본 compose)·`nexus`(운영)로 나뉘어 있다 — 예전에는 셋이 같은 이름이라 F1 에서 dev compose 를 치면 운영 컨테이너가 갈아 끼워졌다.
- dev 포트는 `127.0.0.1` 에만 연다. 다른 기기에서 붙어야 하면 `DEV_BIND_ADDR=0.0.0.0`.

**Dev startup sequence**: Docker (postgres+redis) → `pnpm db:generate` → `pnpm db:push` → `pnpm dev`

### ⚠ 개발 서버는 포트 하나만 쓴다

`pnpm dev`는 `scripts/dev-server.sh`를 통해 **3010 한 포트**로만 뜬다. 포트를 추가하지 않는다.

- dev 인스턴스가 늘어난 만큼 메모리를 먹는다. 운영과 개발이 한 PC 를 쓰던 때
  그게 2026-09-16·09-20 두 번 VM 을 얼려 사이트를 Cloudflare 1033으로 내렸다.
- **운영 서버(F1)는 운영 전용이다(운영자 결정 2026-12-24).** F1 에서는 `pnpm dev`·`pnpm db:push`·
  `docker build`·dev compose 를 돌리지 않는다. 개발은 다른 PC 에서 한다.
- 유닛도 포트도 하나라 중복 기동이 구조적으로 막힌다. 띄우기 전 `pnpm dev:status`로 확인한다.
- `cd apps/web && pnpm dev` 같은 직접 실행은 **메모리 상한을 우회한다.** 쓰지 마라.
  일회성으로 다른 명령을 돌려야 하면 `scripts/dev-capped.sh <명령>`으로 감싼다.
- 상세: `docs/setup/OPERATIONS_RECOVERY.md`의 "개발 PC 의 개발 서버 상한" 항목

## Project Architecture

Turborepo monorepo with pnpm workspaces:

```
apps/
  api/          → NestJS backend (REST + WebSocket), port 4000, prefix /api
  web/          → Next.js 16 App Router frontend, port 3000
packages/
  database/     → @nexus/database — Prisma schema + client (schema at prisma/schema.prisma)
  types/        → @nexus/types — Shared TypeScript types (ApiResponse, User, Auction, WS events)
```

### Backend (apps/api)

NestJS modules in `apps/api/src/modules/`, each following the pattern:

- `*.module.ts` — DI registration
- `*.controller.ts` — HTTP endpoints
- `*.service.ts` — Business logic
- `*.gateway.ts` — Socket.IO WebSocket handler (where applicable)

**Key modules**: auth, user, room, auction, snake-draft, role-selection, match, clan, community, dm, friend, notification, presence, reputation, admin, riot, discord, tasks, stats, upload

**Path alias**: `@/*` → `./src/*`

**Global config**: ValidationPipe (whitelist + transform), GlobalExceptionFilter, Helmet, rate limiting (100 req/min)

### Frontend (apps/web)

- **Routing**: Next.js App Router under `src/app/(root)/`
- **State**: Zustand stores in `src/stores/` (15+ stores: auth, room, auction, match, clan, dm, friend, notification, presence, etc.)
- **Data fetching**: TanStack React Query v5
- **API client**: `src/lib/api-client.ts`
- **Socket client**: `src/lib/socket-client.ts`
- **Path alias**: `@/*` → `./src/*`
- **UI**: TailwindCSS + Radix UI + Framer Motion

### Real-time (Socket.IO)

8 namespace-separated gateways, each with JWT auth:

| Namespace         | Gateway file              | Purpose                       |
| ----------------- | ------------------------- | ----------------------------- |
| `/room`           | room.gateway.ts           | Room chat, join/leave, typing |
| `/auction`        | auction.gateway.ts        | Live bidding, timer, auto-bid |
| `/match`          | match.gateway.ts          | Match events, results         |
| `/role-selection` | role-selection.gateway.ts | Post-auction role assignment  |
| `/clan`           | clan.gateway.ts           | Clan chat                     |
| `/dm`             | dm.gateway.ts             | Direct messages               |
| `/notification`   | notification.gateway.ts   | Real-time alerts              |
| `/presence`       | presence.gateway.ts       | Online status                 |

Client connects per-namespace via `connect*Socket()` functions in `socket-client.ts`. Transport: WebSocket only (no polling fallback). Auth: callback-based token passing.

### Database Design Conventions

- **Soft references**: `ChatMessage.roomId` is nullable with `roomName` snapshot — preserves chat logs after room deletion
- **onDelete: SetNull** preferred over Cascade to preserve historical data
- **DirectMessage**: nullable sender/receiver IDs with username snapshots
- Use `pnpm db:push` (not `prisma migrate dev`) for schema updates

## Language

The project targets Korean users. UI text, commit messages, and communication are in Korean.

## Claude Code 작업 규칙

- **대답은 무조건 한글**: 사용자에게 보이는 모든 글(답변·진행 한 줄·질문·선택지·시안 설명·작업 끝 보고)은 한글로 쓴다. 코드 식별자·명령어·파일 경로만 원문 그대로. 영어로 답해 다섯 번 넘게 지적받았다 — 보내기 전에 한글인지 확인한다.
- **작업 단위 커밋**: 작업 하나가 완료될 때마다 커밋한다.
- **한글 주석**: 코드 주석은 한글로 꼼꼼하게 작성한다.
- **선택지 발생 시 질문**: 구현 방향에 여러 선택지가 있을 경우 임의로 결정하지 않고 반드시 사용자에게 먼저 물어본다.
- **docs TODO 양식**: `.md` 파일에 TODO 항목 작성 시 반드시 아래 형식을 사용한다. 완료 시 `[x]`로 변경한다. 제목 헤더(`###`)만 쓰거나 `#### [ ]` 형태는 사용하지 않는다.
  ```
  - [ ] Task 11: 클랜 상세 페이지 탭 구조
  - [x] Task 10: 클랜 브라우저 카드 리디자인
  ```
- **왼쪽 강조 보더 금지**: 카드·행·목록 항목의 왼쪽에 색 막대(`border-l-2`·`border-l-4`·`borderLeftColor` 등)를 넣어 구분·강조하지 않는다. 사용자가 여러 번 "의미 없는 장식"이라고 지적했다. 구분은 옅은 바탕색(승패·팀 색 tint), 둥근 칸 사이 간격, 배지·글자색, 아이콘으로 한다.
- **폰은 보더리스**: 폰(640px 미만)에서는 카드 테두리를 쓰지 않는다(사용자 결정 2026-11-30). 앱 셸의 `m-borderless` 규칙(`globals.css`)이 `border`+`bg-bg-secondary` 상자의 테두리를 빼고, 다른 카드 안에 있지 않은 바깥 카드는 화면 양끝까지 펼친다. 구분은 바탕색과 간격으로만. 테두리를 지켜야 하는 상자는 `m-keep-border`, 펼치면 안 되는 상자는 `m-no-bleed`. 상자 안 상자는 폰에서 여백을 한 단계 줄이고(`p-3 sm:p-5`), 결과·날짜·라벨 같은 짧은 글자는 `whitespace-nowrap`(한글 이름은 `break-keep`), 오른쪽 배지 칸은 폰에서 아래 줄로 내린다 — 겹마다 여백이 쌓여 글자가 「관/전」처럼 낱자로 꺾였다. 새 화면은 360px 폭으로 확인한다.
- **TODO 완료 표시**: Task 작업 완료 후 반드시 해당 docs TODO 파일의 항목을 `[x]`로 업데이트하고 커밋한다.
