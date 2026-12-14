# 배그 분리 (넥서스 쪽) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 새 배그 저장소 `project_pubg` 를 복사해 두고, 넥서스에서 배그를 끄기 → 코드 삭제 → DB 정리 순으로 걷어낸다. 롤 동작은 바뀌지 않는다.

**Architecture:** 세 단계는 브랜치와 배포를 따로 쓴다.

- **1단계:** 들어오는 문만 닫는다. 게임 정의 끄기, 입력 검증, HTTP 경로 등록 해제, 랜딩 문구.
- **2단계:** 배그 코드를 지우고 게임 타입을 `"LOL"` 하나로 좁힌다.
- **3단계:** 가드가 붙은 Prisma 마이그레이션 하나로 배그 테이블과 칸을 지운다.

게임 구분 축(`gameTitle` 칸, `/lol/...` 주소)은 유지한다.

**Tech Stack:** NestJS 12 + Jest(ESM, vm 모듈), Next.js 16(App Router), Prisma 7 + PostgreSQL 16, pnpm 10 + turbo, 로컬 Playwright(화면 확인)

**Spec:** `docs/features/2026-12-14-pubg-split-design.md`

## Global Constraints

- **시점:** 넥서스 쪽 작업(Task 2~)은 12/20 서버 이전이 끝난 뒤 시작한다. Task 1(복사)은 Task 7 의 main 반영 전이면 언제든 된다.
- **커밋 종류:** `refactor`·`fix` 만 쓰고 `feat` 는 쓰지 않는다.
- **언어:** 커밋 메시지, 코드 주석, 화면 문구는 한글이다.
- **커밋 끝 두 줄:**
  - `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  - `Claude-Session: https://claude.ai/code/session_01Js9TpFWYfrFKrwDSccieXR`
- **외부 반영:** push 와 GitHub 저장소 생성은 사용자가 지시할 때만 한다.
- **단계 경계:** 단계 경계를 넘는 커밋은 만들지 않는다.
- **커밋 전 검사:** 린트와 prettier 를 통과시킨다. `git add` 는 파일을 지정해서 한다. 메인 폴더에 남의 미커밋 변경이 있으니, 작업은 워크트리 `/home/haru/projects/nexus-pubg-split` 에서만 한다.
- **무거운 명령:** `scripts/dev-capped.sh` 아래에서 돌린다.
  - API jest 는 `--maxWorkers=2 --silent` 로 돌리고, 앞에 `--` 를 붙이지 않는다.
  - 호스트에서 dev compose 와 `next build` 는 금지다.
- **운영 DB:** 직접 조회하지 않는다. 데이터 확인은 공개 API, 관리자 화면, 마이그레이션 가드로 한다.
- **롤 보존:** 롤 동작은 바뀌지 않는다. 롤 테스트 케이스는 하나도 지우지 않는다.
- **화면 규칙:** 1280·360 폭에서 확인한다. 왼쪽 강조 보더는 쓰지 않는다. 폰 보더리스 규칙(`m-borderless`)을 유지한다.
- **`/pubg/...`:** 404 로 만든다. 안내 페이지도 리다이렉트도 두지 않는다.
- **새 저장소:** 공개, 이름 `mintscrew-bar/project_pubg`, `main` 만, 태그 제외, push 전에 Actions 를 끈다.
- **남기는 DB 값:** `GameTitle` enum 의 `PUBG` 값과 `RoomOutcome` 의 배그 행은 남긴다.

## Review Focus

1. **브라우저에 남은 배그 흔적:** localStorage `nexus:last-game=PUBG`, 진행 중이던 배그 방 기록(`useMyMatchInProgress`) → 롤 화면이 나와야 하고, 404 로 튕기는 루프가 없어야 한다. (Task 5 smoke)
2. **옛 링크:** `/pubg/tournaments/<id>`, `/pubg/tournaments/<id>/scrim`, `?game=pubg` 가 붙은 `/clans`·`/community` → 404 또는 롤 화면이어야 하고, 500 이나 pageerror 가 없어야 한다. (Task 5 smoke)
3. **디스코드 옛 명령 옵션:** `game:PUBG`, `pubgmode`, 배그 정원(32~100)으로 호출 → 안내 문구로 답하고 방을 만들지 않으며, 예외가 없어야 한다. 2단계 뒤에는 등록 명령에 배그가 없어야 한다. (Task 4·10 테스트)
4. **DB 에 남은 `gameTitle = 'PUBG'` 행:** `RoomOutcome` 통계, 가드로 남은 게시판·클랜 → 관리자 통계·목록은 롤만 집계하고 예외가 없어야 한다. (Task 10 테스트)
5. **마이그레이션 가드:**
   - 글 있는 배그 게시판과 배그 클랜은 남는다.
   - `games=[LOL,PUBG]` 스트리머는 `[LOL]` 이 되고, `[PUBG]` 스트리머는 `[]` 가 된다.
   - 롤 데이터는 그대로다. (Task 15 스크립트)

---

## 공통 명령 (각 Task 가 이 이름으로 부른다)

워크트리 `/home/haru/projects/nexus-pubg-split` 에서 실행한다. `$WS` 는 `sdd-workspace` 가 알려 주는 이 계획의 작업 폴더다.

| 이름                | 명령                                                                                                                                                                        | 통과 기준                                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `SETUP`             | `scripts/dev-capped.sh pnpm install --frozen-lockfile && scripts/dev-capped.sh pnpm db:generate && pnpm --filter @nexus/types build`                                        | 오류 없이 끝남                                                                                                                         |
| `API_TEST <패턴>`   | `cd apps/api && DISCORD_BOT_TOKEN= RIOT_API_KEY= ../../scripts/dev-capped.sh pnpm test <패턴> --silent`                                                                     | 지정 스위트 통과                                                                                                                       |
| `API_SUITE`         | `cd apps/api && DISCORD_BOT_TOKEN= RIOT_API_KEY= ../../scripts/dev-capped.sh pnpm test --maxWorkers=2 --silent > "$WS/api-suite.log" 2>&1; tail -8 "$WS/api-suite.log"`     | `failed` 0. 로컬 메모리 부족으로 스위트 1~2개가 죽는 건 원래 있던 현상이다. 죽은 스위트를 `API_TEST` 로 하나씩 다시 돌려 통과하면 된다 |
| `TYPES`             | `pnpm --filter @nexus/types build`                                                                                                                                          | 오류 없음                                                                                                                              |
| `API_TSC`           | `cd apps/api && ../../scripts/dev-capped.sh pnpm exec tsc --noEmit -p tsconfig.json`                                                                                        | 출력 없음                                                                                                                              |
| `WEB_TSC`           | `cd apps/web && ../../scripts/dev-capped.sh pnpm exec tsc --noEmit`                                                                                                         | 출력 없음                                                                                                                              |
| `LINT`              | `pnpm --filter @nexus/api lint && pnpm --filter @nexus/web lint && pnpm exec prettier --check $(git diff --name-only origin/main -- '*.ts' '*.tsx' '*.md' '*.css' '*.yml')` | 오류 없음                                                                                                                              |
| `PUBG_GREP <경로…>` | `git grep -nIiE "pubg\|배그\|배틀그라운드\|scrim([^i]\|$)\|kill-?match\|킬내기" -- <경로…>`                                                                                 | 기대 결과는 각 Task 에 적는다. `scrim([^i]\|$)` 는 `discriminator` 를 피하려는 것이다                                                  |
| `WEB_DEV`           | 아래 순서로 띄운다                                                                                                                                                          | `curl -s -o /dev/null -w "%{http_code}" localhost:3010/lol` → `200`                                                                    |
| `SMOKE`             | `LD_LIBRARY_PATH=/home/haru/comfy-work/pwlibs/libs/usr/lib/x86_64-linux-gnu node "$WS/smoke.cjs"`                                                                           | 마지막 줄 `SMOKE OK`                                                                                                                   |

**`WEB_DEV` 띄우는 순서:**

1. `cd /home/haru/projects/nexus && pnpm dev:status` 로 확인한다. 메인 폴더 dev 서버가 켜져 있으면 사용자에게 묻고 `pnpm dev:stop` 한다. 포트 3010 은 하나뿐이다.
2. 워크트리에 `apps/web/.env.local` 을 만든다. 내용은 `API_URL=https://labs-nexus.com`, `NEXT_PUBLIC_API_URL=https://labs-nexus.com`. gitignore 대상인지 `git check-ignore` 로 확인한다.
3. `bash scripts/dev-server.sh start` 로 띄운다.
4. 다 쓰면 `bash scripts/dev-server.sh stop` 으로 끈다.

**`smoke.cjs`** 는 Task 5 에서 만든다. playwright 는 `require(process.env.HOME + "/.npm/_npx/e41f203b7505f1fb/node_modules/playwright")` 로 불러온다.

---

## 0단계 — 저장소 복사

### Task 1: 새 저장소 `project_pubg` 만들고 복사

**Files:** 저장소 안 변경 없음.

**Interfaces:**

- Produces: `https://github.com/mintscrew-bar/project_pubg`. `main` = 복사 시점의 넥서스 origin/main, Actions 꺼짐.

- [ ] **Step 1: 사용자 확인 (멈춤)**
  - 1단계가 아직 main 에 없는지 본다: `git fetch origin && git log origin/main --oneline -i --grep "배그로 들어가는 길"` → 비어 있어야 한다.
  - 사용자에게 알린다: "`mintscrew-bar/project_pubg`(공개)를 만들고 origin/main `<sha>` 를 올립니다". 답을 받은 뒤 진행한다.
- [ ] **Step 2: 빈 공개 저장소 만들기**
  - Run: `gh repo create mintscrew-bar/project_pubg --public --description "배틀그라운드 내전 플랫폼 (넥서스에서 분리)"`
  - Expected: 저장소 URL 출력. README·라이선스는 만들지 않는다.
- [ ] **Step 3: push 전에 Actions 끄기**
  - Run: `gh api -X PUT repos/mintscrew-bar/project_pubg/actions/permissions -F enabled=false && gh api repos/mintscrew-bar/project_pubg/actions/permissions -q .enabled`
  - Expected: `false`
- [ ] **Step 4: main 만 올리기**
  - Run: `SHA=$(git rev-parse origin/main) && git push https://github.com/mintscrew-bar/project_pubg.git "$SHA:refs/heads/main"`
  - Expected: `* [new branch] ... -> main`. 인증이 실패하면 `gh auth setup-git` 뒤 다시 한다. 원격(remote)은 등록하지 않는다.
- [ ] **Step 5: 확인**
  - Run: `gh api repos/mintscrew-bar/project_pubg/branches/main -q .commit.sha; gh api repos/mintscrew-bar/project_pubg/tags -q length; gh api repos/mintscrew-bar/project_pubg/actions/permissions -q .enabled`
  - Expected: 각각 `$SHA`, `0`, `false`
  - 결과를 ledger 에 적는다. 커밋은 없다.

---

## 1단계 — 배그 끄기 (브랜치 `refactor/pubg-split-1-off`)

시작: `cd /home/haru/projects/nexus-pubg-split && git fetch origin && git switch -c refactor/pubg-split-1-off && git rebase origin/main && SETUP`
(설계 문서와 이 계획의 커밋이 같이 실린다.)

### Task 2: API — 배그 게임 입력을 받지 않는다

**Files:**

- Create: `apps/api/src/common/dto/active-game-title.ts`
- Test: `apps/api/src/common/dto/active-game-title.spec.ts`
- Modify: 아래 파일의 `@IsEnum(GameTitle…)` 를 모두 `@IsActiveGameTitle(…)` 로 바꾼다. 기존 옵션(`each: true`, `message` 등)은 그대로 넘긴다.
  - `common/dto/game-scope.dto.ts:7`
  - `admin/dto/admin-query.dto.ts:28`. 같은 파일 `:259` 의 `@IsIn(["ALL", "LOL", "PUBG"])` 는 `["ALL", "LOL"]` 로 바꾼다.
  - `board/dto/create-board.dto.ts:21`, `board/dto/update-board.dto.ts:21`
  - `clan/dto/clan-query.dto.ts:14,20`, `clan/dto/create-clan.dto.ts:34`
  - `community/dto/community-query.dto.ts:10,62`, `community/dto/create-post.dto.ts:55`
  - `room/dto/create-room.dto.ts:56`, `room/dto/room-query.dto.ts:23`
  - `user/dto/upsert-streamer-profile.dto.ts:27,37,48`

  경로는 모두 `apps/api/src/modules/…` 기준이다. 단, `common/…` 은 `apps/api/src/common/…` 이다.

**Interfaces:**

- Produces (`active-game-title.ts`):
  - `export const ACTIVE_GAME_TITLES = ["LOL"] as const;`
  - `export type ActiveGameTitle = (typeof ACTIVE_GAME_TITLES)[number];`
  - `export function IsActiveGameTitle(options?: ValidationOptions): PropertyDecorator` — `IsIn(ACTIVE_GAME_TITLES, { message: "지원하지 않는 게임입니다.", ...options })`
  - `export function isActiveGameTitle(value: unknown): value is ActiveGameTitle`
  - 파일 주석에 "DB enum 에는 PUBG 가 과거 기록 때문에 남아 있다" 를 적는다.

- [ ] **Step 1: 실패하는 테스트 작성**

  위 Modify 목록의 DTO·필드를 빠짐없이 표로 만든다.

  ```ts
  const cases: Array<[string, new () => object, string, unknown, unknown]> = [
    // [이름, DTO, 필드, 거절할 값, 통과할 값]
    ["CreateRoomDto", CreateRoomDto, "gameTitle", "PUBG", "LOL"],
    [
      "UpsertStreamerProfileDto",
      UpsertStreamerProfileDto,
      "<48줄 필드>",
      ["LOL", "PUBG"],
      ["LOL"],
    ],
    ["AdminQuery <259줄 DTO>", Dto259, "<필드>", "PUBG", "ALL"],
    // …나머지 전부
  ];
  const fieldErrors = async (Dto, field, value) =>
    (await validate(plainToInstance(Dto, { [field]: value }))).filter(
      (e) => e.property === field,
    );

  it.each(cases)("%s.%s 은 배그를 거절한다", async (_n, Dto, field, bad) => {
    expect((await fieldErrors(Dto, field, bad)).length).toBeGreaterThan(0);
  });
  it.each(cases)("%s.%s 은 롤을 받는다", async (_n, Dto, field, _bad, good) => {
    expect(await fieldErrors(Dto, field, good)).toEqual([]);
  });
  it("isActiveGameTitle", () => {
    expect(isActiveGameTitle("LOL")).toBe(true);
    expect(isActiveGameTitle("PUBG")).toBe(false);
  });
  ```

- [ ] **Step 2: 실패 확인**
  - Run: `API_TEST src/common/dto/active-game-title`
  - Expected: FAIL. `active-game-title` 모듈이 없어서다.
- [ ] **Step 3: `active-game-title.ts` 를 만들고 DTO 를 바꾼다.** 쓰지 않게 된 `GameTitle` import 는 지운다.
- [ ] **Step 4: 통과 확인**
  - Run: `API_TEST src/common/dto/active-game-title` → PASS
  - Run: `API_TEST src/common/body-dto.http` → PASS
- [ ] **Step 5: 커밋**
  - `git add` 대상: 새 파일 2개와 수정한 DTO
  - 메시지: `refactor(api): 배그 게임 입력을 받지 않는다 — 게임 검증을 롤 하나로`

### Task 3: API — 배그·스크림 HTTP 경로를 닫고 킬내기 수집을 멈춘다

**Files:**

- Modify: `apps/api/src/modules/pubg/pubg.module.ts`, `apps/api/src/modules/scrim/scrim.module.ts`
  - `controllers` 를 빈 배열로 둔다. providers 는 그대로 둔다(DiscordModule 이 `PubgRankingService` 를 쓴다).
- Modify: `apps/api/src/modules/scrim/kill-match-collector.service.ts:90`
  - `tick()` 은 아무것도 하지 않고 돌아간다. 이유는 주석으로 적는다.
- Modify: `apps/api/src/modules/scrim/kill-match-collector.service.spec.ts`
  - `tick()` 이 수집하는 것을 검사하던 케이스를 지운다. 배그 전용 테스트이고, 2단계에서 파일째 지워진다.
- Test: `apps/api/src/modules/pubg/pubg-retired.spec.ts`

- [ ] **Step 1: 실패하는 테스트 작성**

  ```ts
  it("배그·스크림 HTTP 경로를 등록하지 않는다", () => {
    expect(Reflect.getMetadata("controllers", PubgModule) ?? []).toEqual([]);
    expect(Reflect.getMetadata("controllers", ScrimModule) ?? []).toEqual([]);
  });
  it("킬내기 수집기는 돌지 않는다", async () => {
    const redis = { acquireLock: jest.fn() };
    const svc = new KillMatchCollectorService(
      /* 생성자 순서대로 — redis 자리에 위 객체, api 는 { isEnabled: true }, config 는 { get: () => undefined } */
    );
    await svc.tick();
    expect(redis.acquireLock).not.toHaveBeenCalled();
  });
  ```

- [ ] **Step 2: 실패 확인**
  - Run: `API_TEST src/modules/pubg/pubg-retired` → FAIL (controllers 가 비어 있지 않음)
- [ ] **Step 3: 모듈 두 개와 `tick()` 을 바꾸고, 기존 spec 의 `tick` 케이스를 지운다.**
- [ ] **Step 4: 통과 확인**
  - Run: `API_TEST src/modules/pubg src/modules/scrim src/modules/discord` → PASS
  - Run: `API_TSC` → 출력 없음
- [ ] **Step 5: 커밋**
  - 메시지: `refactor(api): 배그·스크림 HTTP 경로를 닫고 킬내기 자동 수집을 멈춘다`

### Task 4: 디스코드 봇 — 배그를 고른 명령에 안내로 답한다

**Files:**

- Modify: `apps/api/src/modules/discord/bot-command-format.ts`
- Modify: `apps/api/src/modules/discord/discord-bot.service.ts`
  - `handleStatsCommand`(2725줄 `gameOption` 부근)
  - `handleLeaderboardCommand`(2850줄)
  - `handleScheduleCommand`(3390줄 `getString("game")` 부근)
- Test: `apps/api/src/modules/discord/bot-command-format.spec.ts`, `apps/api/src/modules/discord/discord-bot.service.spec.ts`

**Interfaces:**

- Produces (`bot-command-format.ts`):
  - `export const RETIRED_GAME_NOTICE = "배틀그라운드는 넥서스에서 빠졌어요. 지금은 롤 내전만 열 수 있어요.";`
  - `export function retiredGameNotice(game: string | null | undefined): string | null` — `"PUBG"` 이면 안내문, 아니면 `null`

- [ ] **Step 1: 실패하는 테스트 작성**
  - `bot-command-format.spec.ts`:
    ```ts
    expect(retiredGameNotice("PUBG")).toBe(RETIRED_GAME_NOTICE);
    expect(retiredGameNotice("LOL")).toBeNull();
    expect(retiredGameNotice(null)).toBeNull();
    ```
  - `discord-bot.service.spec.ts`: 새 `describe("배그 명령 거절")` 을 만든다. 기존 describe 들처럼 서비스를 목으로 만든다.
    - 목 interaction: `options.getString` 이 `{ game: "PUBG", pubgmode: "KILL_MATCH", platform: "STEAM", mode: "AUCTION", time: "21:00" }` 에서 값을 돌려준다. `deferReply`·`editReply`·`reply` 는 `jest.fn()`.
    - 세 핸들러마다 확인한다:
      - 응답(`editReply` 또는 `reply`) 인자에 `RETIRED_GAME_NOTICE` 가 들어 있다.
      - 개설 핸들러는 방 생성(`roomService.create` 등, 핸들러가 실제로 부르는 함수)을 부르지 않는다.
- [ ] **Step 2: 실패 확인**
  - Run: `API_TEST src/modules/discord/bot-command-format src/modules/discord/discord-bot.service` → FAIL
- [ ] **Step 3: 구현**
  - 함수를 추가한다.
  - 세 핸들러에서 `game` 옵션을 읽은 바로 뒤에 `retiredGameNotice` 결과가 있으면 그것으로 답하고 `return` 한다. 응답 방식(`reply`/`editReply`)은 그 핸들러가 이미 defer 했는지에 맞춘다.
- [ ] **Step 4: 통과 확인**
  - Run: `API_TEST src/modules/discord` → PASS
- [ ] **Step 5: 커밋**
  - 메시지: `fix(discord): 배그를 고른 봇 명령에 넥서스에서 빠졌다고 답한다`

### Task 5: 웹 — 배그로 들어가는 길을 닫는다

**Files:**

- Modify: `packages/types/src/games.ts` — PUBG `enabled: false`
- Modify: `apps/web/src/app/[game]/layout.tsx`
  - `generateStaticParams` 는 `enabledGames()` 기준으로 바꾼다.
  - `!game.enabled` 분기는 "준비 중" 화면 대신 `notFound()` 로 바꾼다.
- Modify: `apps/web/src/components/layout/GameSwitcher.tsx` — `enabledGames()` 기준으로 바꾸고, 2개 미만이면 `null` 을 돌려준다.
- Modify: `apps/web/src/lib/last-game.ts:32` — `"LOL"` 만 받는다.
- Modify: `apps/web/src/lib/clan-game.ts` — `/pubg`·`?game=pubg` 여도 `"LOL"` 을 돌려준다.
- Modify: `apps/web/src/app/clans/create/page.tsx:45-46,196` — 게임 고르기 버튼을 없애고 `"LOL"` 로 고정한다.
- Modify: 배그를 고르는 탭·필터를 지운다.
  - `apps/web/src/app/clans/page.tsx`
  - `apps/web/src/components/clan/ClanViewTabs.tsx`
  - `apps/web/src/app/streamers/page.tsx`
  - `apps/web/src/components/admin/content/BoardsTab.tsx:294`
- Modify: `apps/web/src/components/profile/UserProfilePage.tsx:309-312` — `GAME_TITLES` 대신 켜진 게임만 쓴다.
- Create(커밋 안 함): `$WS/smoke.cjs`

- [ ] **Step 1: 실패하는 smoke 작성 (`$WS/smoke.cjs`)**

  기준 주소는 `http://localhost:3010`.

  - **상태 코드:**

    | 기대  | 주소                                                                                                              |
    | ----- | ----------------------------------------------------------------------------------------------------------------- |
    | `404` | `/pubg`, `/pubg/ranking`, `/pubg/tournaments/x`, `/pubg/tournaments/x/scrim`                                      |
    | `200` | `/`, `/lol`, `/lol/tournaments`, `/clans`, `/clans?game=pubg`, `/community`, `/community?game=pubg`, `/streamers` |

  - **화면 글자:** 아래 페이지의 `document.body.innerText` 에 `/배그|배틀그라운드/` 가 없어야 한다. 페이지 목록은 상수 `NO_PUBG_TEXT` 에 둔다.
    - `/lol`, `/lol/tournaments`, `/clans`, `/clans?game=pubg`, `/community`, `/streamers`
  - **브라우저에 남은 흔적:** localStorage `nexus:last-game` 을 `"PUBG"` 로 넣고 `/` → `/clans` 를 연다. 최종 URL 에 `pubg` 가 없어야 하고 pageerror 가 없어야 한다.
  - **사이트맵:** `/sitemap.xml` 본문에 `/pubg` 가 없어야 한다.
  - **모든 페이지 공통:**
    - 콘솔 에러, pageerror, 5xx 응답이 없어야 한다. 광고·분석 도메인과 RSC 프리페치 `ERR_ABORTED` 는 뺀다.
    - 1280×800 과 360×780 전체 화면을 `$WS/shots/<단계>-<경로>-<폭>.png` 로 저장한다.
  - 전부 통과하면 `SMOKE OK` 를 찍는다. 실패하면 실패 목록을 찍고 `process.exit(1)` 한다.

- [ ] **Step 2: 실패 확인**
  - Run: `WEB_DEV` 후 `SMOKE`
  - Expected: FAIL (`/pubg` 가 200, `/clans?game=pubg` 화면에 "배틀그라운드")
- [ ] **Step 3: 위 Files 대로 바꾼다.** 바꾼 뒤 `TYPES` 를 돌린다. 웹은 `@nexus/types` 의 dist 를 읽는다.
- [ ] **Step 4: 통과 확인**
  - Run: `SMOKE` → `SMOKE OK`
  - Run: `WEB_TSC` → 출력 없음
- [ ] **Step 5: 커밋**
  - `git add` 대상: 수정 파일만. `.env.local` 과 smoke 는 넣지 않는다.
  - 메시지: `refactor(web): 배그로 들어가는 길을 닫는다 — /pubg 는 404, 게임 선택에서 배그 제거`

### Task 6: 웹 — 랜딩의 배그 흔적 7곳 정리

**Files:**

- Modify: `apps/web/src/app/_components/LandingContent.tsx` (86-92 주석, 103, 128~ `pubgHighlights`, 765, 781-782, 905-939 섹션, 1095, 1119)
- Modify: `apps/web/src/lib/seo.ts:2`
- Delete: `apps/web/src/components/games/GamePickerCards.tsx`. 먼저 `git grep -n GamePickerCards` 로 랜딩 말고 쓰는 곳이 없는지 확인한다.

**확정 문구** (사용자가 이 계획에서 검토한다):

| #   | 자리                  | 바꾼 뒤                                                                           |
| --- | --------------------- | --------------------------------------------------------------------------------- |
| 1   | `<GamePickerCards />` | 줄 삭제                                                                           |
| 2   | 첫 화면 설명문        | `모집부터 팀 편성·경기·결과 기록까지, 롤 내전에 맞는 흐름으로 한 번에 이어집니다` |
| 3   | `heroSignals`         | `"롤 · 배그 지원"` 항목 삭제                                                      |
| 4   | 배그 섹션             | `pubgHighlights` 상수와 그걸 그리는 `<section>` 삭제                              |
| 5   | 맨 아래 시작 버튼 옆  | `로그인하고 바로 시작`                                                            |
| 6   | 바닥글                | `롤 내전의 로비, 팀 구성, 경기 결과를 연결하는 운영 플랫폼입니다`                 |
| 7   | `SITE_TITLE`          | `Nexus - 롤 내전 운영 플랫폼`                                                     |

파일 위 주석은 "게임 입구는 첫 화면의 「내전 시작하기 / 열린 내전 보기」 버튼이다" 로 고친다.

- [ ] **Step 1: smoke 를 늘린다**
  - `NO_PUBG_TEXT` 에 `/` 를 넣는다.
  - `/` 의 `document.title` 이 `Nexus - 롤 내전 운영 플랫폼` 인지 확인하는 검사를 넣는다.
- [ ] **Step 2: 실패 확인**
  - Run: `SMOKE` → FAIL (`/` 에 "배그", 제목 다름)
- [ ] **Step 3: 표대로 바꾼다.**
  - OG 이미지(`seo.ts` 의 `DEFAULT_OG_IMAGES` 가 가리키는 파일)를 열어 배그 글자나 그림이 있는지 본다.
  - 있으면 ledger 에 적고 사용자에게 알린다. 이 계획에서는 이미지를 바꾸지 않는다.
- [ ] **Step 4: 통과 확인과 사용자 확인 (멈춤)**
  - Run: `SMOKE` → `SMOKE OK`
  - Run: `WEB_TSC`
  - `$WS/shots/` 의 랜딩 1280·360 캡처를 사용자에게 보낸다(SendUserFile). 답을 받은 뒤 커밋한다.
- [ ] **Step 5: 커밋**
  - 메시지: `fix(web): 랜딩에서 배그 소개를 빼고 롤 기준 문구로`

### Task 7: 1단계 마무리 — 전체 확인과 배포

- [ ] **Step 1: 전체 확인**
  - Run: `API_SUITE`, `API_TSC`, `WEB_TSC`, `LINT`, `SMOKE`
  - Expected: 모두 통과
  - 다 쓰면 `bash scripts/dev-server.sh stop` 으로 dev 서버를 끈다.
- [ ] **Step 2: 배포 요청 (멈춤)**
  - Task 1 이 끝났는지 확인한다: `gh api repos/mintscrew-bar/project_pubg/branches/main -q .name` → `main`
  - 사용자에게 push 를 요청한다. 지시를 받으면 `git rebase origin/main` 한 뒤 `git push origin HEAD:main` 한다. 둘은 따로 실행한다.
- [ ] **Step 3: 배포 확인**
  - CD 실행을 `gh api repos/mintscrew-bar/project_nexus/actions/runs?per_page=5` 로 확인한다. 버전 범프 커밋 SHA 로 돈다.
  - Run:
    ```bash
    for u in /pubg /pubg/ranking /lol /api/pubg/ranking "/api/clans?gameTitle=PUBG" "/api/clans?gameTitle=LOL"; do
      printf "%s %s\n" "$(curl -s -o /dev/null -w '%{http_code}' "https://labs-nexus.com$u")" "$u"
    done
    ```
  - Expected: `404 404 200 404 400 200`

---

## 2단계 — 코드 삭제 (브랜치 `refactor/pubg-split-2-remove`)

시작: 1단계가 운영에 반영된 뒤 `git fetch origin && git switch -c refactor/pubg-split-2-remove origin/main && SETUP`

모든 Task 에 적용하는 규칙:

- `if (배그) A else B` 는 B 만 남긴다. 롤 경로의 동작은 바꾸지 않는다.
- spec 에서 지운 케이스가 배그 것뿐인지 확인한다.
  - Run: `git diff -U0 origin/main -- 'apps/api/src/**/*.spec.ts' | grep -E '^-\s*(it|test|describe)(\.each)?\('`
  - Expected: 출력의 모든 줄에 배그·PUBG·스크림·킬내기·scrim·kill·battle 중 하나가 들어 있다. 예외가 있으면 그 케이스를 되살린다.

### Task 8: API — 배그·스크림 모듈 삭제

**Files:**

- Delete:
  - `apps/api/src/modules/pubg/` 전체 (Task 3 의 `pubg-retired.spec.ts` 포함)
  - `apps/api/src/modules/scrim/` 전체
  - `apps/api/src/modules/room/pubg-battle-royale.spec.ts`, `apps/api/src/modules/room/pubg-room.spec.ts`
  - `apps/api/src/modules/admin/admin.service.scrim.spec.ts`
- Modify:
  - `apps/api/src/app.module.ts:21-22` 와 `imports` 배열
  - `apps/api/src/modules/discord/discord.module.ts:13`
  - `apps/api/src/modules/discord/discord-bot.service.ts:74,206` — `PubgRankingService` 의존과 그걸 쓰는 배그 리더보드 분기

- [ ] **Step 1: 관문 확인 (RED)**
  - Run: `git grep -nE "modules/(pubg|scrim)|\.\./(pubg|scrim)/" -- apps/api/src`
  - Expected: 결과가 있음 (지금은 실패 상태)
- [ ] **Step 2: 지우고 import 를 정리한다.**
- [ ] **Step 3: 통과 확인**
  - Step 1 명령 → 결과 없음
  - `API_TSC` → 출력 없음
  - `API_TEST src/modules/discord src/app` → PASS
  - ledger: `Ruling: pubg-retired.spec.ts 삭제 — 검사 대상 모듈이 사라짐`
- [ ] **Step 4: 커밋**
  - 메시지: `refactor(api): 배그·스크림 모듈을 지운다`

### Task 9: API — 방·경매·역할 선택·대진의 배그 분기 삭제

**Files (Modify, 각자의 spec 안 배그 케이스 포함):**

- room: `room.service.ts`, `dto/create-room.dto.ts`, `dto/room-query.dto.ts`, `room-invite.service.ts`, `room-nudge.service.ts`, `snake-draft.service.ts`, `room.controller.ts`
- `auction/auction.service.ts`
- role-selection: `role-selection.service.ts`, `role-selection.gateway.ts`
- `match/match-bracket.service.ts`
- common: `common/utils/room-title.util.ts`, `modules/common/room-outcome.util.ts`

- [ ] **Step 1: 관문 확인 (RED)**
  - Run: `PUBG_GREP apps/api/src/modules/room apps/api/src/modules/auction apps/api/src/modules/role-selection apps/api/src/modules/match apps/api/src/common/utils apps/api/src/modules/common`
  - Expected: 결과가 있음
- [ ] **Step 2: 분기를 지운다.** `pubgPlatform`·`pubgGameMode` 를 읽거나 쓰는 Prisma `select`/`data` 도 지운다. 컬럼은 3단계까지 남아 있지만 아무도 쓰지 않게 된다.
- [ ] **Step 3: 통과 확인**
  - Step 1 명령 → 결과 없음
  - `API_TSC`
  - `API_TEST src/modules/room src/modules/auction src/modules/role-selection src/modules/match src/modules/common` → PASS
  - spec 삭제 확인 명령 → 배그 케이스만 지워졌음
- [ ] **Step 4: 커밋**
  - 메시지: `refactor(api): 방·경매·역할 선택·대진의 배그 분기를 지운다`

### Task 10: API — 관리자·디스코드·사용자·스트리머의 배그 분기 삭제

**Files:**

- Modify:
  - admin: `admin.service.ts`, `admin.controller.ts`, `admin-stats-snapshot.service.ts`, `admin-ops-alert.service.ts`, `dto/admin-query.dto.ts`
  - discord: `discord-bot.service.ts` (명령 옵션의 배그 선택지 `game`·`pubgmode`·`platform`, 배그 정원 선택지, 도움말 1927·1958줄), `room-progress-panel.ts`, `discord-schedule.service.ts`, `bot-command-format.ts`, `discord-admin-alert.service.ts`
  - user: `user.service.ts`, `user.controller.ts`
  - streamer: `streamer.service.ts`, `streamer.controller.ts`
- Create: `apps/api/src/modules/discord/slash-commands.ts`
  - `export function buildSlashCommands(): RESTPostAPIApplicationCommandsJSONBody[]`
  - `discord-bot.service.ts` 1079-1329줄의 명령 목록을 그대로 옮긴다(`this` 를 쓰지 않는다). `registerCommands()` 는 이걸 부른다.
- Delete: Task 4 의 `retiredGameNotice`·`RETIRED_GAME_NOTICE`, 이를 쓰는 세 곳, 그 테스트. ledger: `Ruling: 등록 명령에서 배그 옵션이 사라져 디스코드가 옛 옵션 호출을 막으므로 안내 함수가 필요 없다`
- Test:
  - `apps/api/src/modules/discord/slash-commands.spec.ts`
  - 통계 스냅샷 spec: 기존 `admin-stats-snapshot.service` spec 이 있으면 거기에, 없으면 새로 만든다.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `slash-commands.spec.ts`:
    ```ts
    it("등록 명령에 배그 흔적이 없다", () => {
      expect(JSON.stringify(buildSlashCommands())).not.toMatch(
        /PUBG|배그|배틀그라운드|pubgmode/,
      );
    });
    ```
  - 통계: `RoomOutcome` 을 `gameTitle` 별로 집계하는 함수(스냅샷 계산)에 `gameTitle: "PUBG"` 행이 섞인 입력을 준다. 결과에 PUBG 항목이 없고, LOL 합계는 LOL 행 수와 같아야 한다. 예외도 없어야 한다.
- [ ] **Step 2: 실패 확인**
  - Run: `API_TEST src/modules/discord/slash-commands src/modules/admin` → FAIL
- [ ] **Step 3: 분기를 지운다.**
  - DB 에서 읽은 `gameTitle` 을 다루는 곳은 쿼리 `where: { gameTitle: "LOL" }` 이나 `isActiveGameTitle` 로 거른다.
  - 관리자 쿼리의 게임 필터 파라미터는 남겨도 되지만 LOL 만 받는다(Task 2 의 데코레이터).
- [ ] **Step 4: 통과 확인**
  - `API_TEST src/modules/admin src/modules/discord src/modules/user src/modules/streamer` → PASS
  - `PUBG_GREP apps/api/src` → `active-game-title.ts` 의 이유 주석과, DB 행을 롤로 거르는 곳의 이유 주석만 남는다. 남은 줄은 ledger 에 적는다.
  - `API_TSC`
- [ ] **Step 5: 커밋**
  - 메시지: `refactor(api): 관리자·디스코드 봇·사용자·스트리머의 배그 분기를 지운다`

### Task 11: 웹 — 배그 전용 화면과 배그 테마 삭제

**Files:**

- Delete:
  - `apps/web/src/components/pubg/` 전체
  - `apps/web/src/app/[game]/tournaments/[id]/scrim/` 전체
  - `apps/web/src/app/[game]/matches/_PubgMatchesPage.tsx`, `apps/web/src/app/[game]/ranking/_PubgRankingPage.tsx`
  - `apps/web/src/app/[game]/guide/_content/pubg.tsx`
  - `apps/web/src/app/dev/pubg-scrim-flow/`
  - `apps/web/src/components/admin/game/ScrimsTab.tsx`
  - `apps/web/src/components/layout/PubgSurfaceGrain.tsx`
  - `apps/web/src/components/profile/PubgAccountsManager.tsx`
- Modify: 위 파일을 쓰던 곳.
  - `[game]/matches/page.tsx`, `[game]/matches/layout.tsx`, `[game]/ranking/page.tsx`
  - `[game]/tournaments/[id]/layout.tsx`
  - `[game]/guide/*` (guide/page.tsx 와 하위 6쪽의 배그 분기)
  - `app/admin/page.tsx`, `app/dev/game-home/page.tsx`
  - `components/layout/AppShell.tsx` (`game-pubg` 클래스·그레인)
  - `app/globals.css` (`.game-pubg` 규칙), `apps/web/tailwind.config.ts` (배그 토큰)
  - `lib/api-client.ts` (배그·스크림 함수와 타입), `lib/socket-client.ts` (`connectScrimSocket` 등), `lib/guide-links.ts`, `lib/seo.ts` (배그 항목)

- [ ] **Step 1: 관문 확인 (RED)**
  - Run: `git grep -nE "components/pubg|_Pubg|ScrimsTab|PubgSurfaceGrain|PubgAccountsManager|ScrimSocket|game-pubg|guide/_content/pubg" -- apps/web`
  - Expected: 결과가 있음
- [ ] **Step 2: 지우고 쓰던 곳을 정리한다.**
- [ ] **Step 3: 통과 확인**
  - Step 1 명령 → 결과 없음
  - `WEB_TSC`
  - `WEB_DEV` → `SMOKE` → `SMOKE OK`
- [ ] **Step 4: 커밋**
  - 메시지: `refactor(web): 배그 전용 화면과 배그 테마를 지운다`

### Task 12: 웹 — 공용 화면의 배그 분기 삭제

**Files (Modify):** `apps/web/src/` 아래.

- rooms·domain: `components/rooms/{RoomCreationForm,RoomList,RoomInvitePopup,TeamModeHelp}.tsx`, `components/domain/{RoomSettingsModal,RoomCard,PlayerHoverCard,FriendsPanel}.tsx`
- 로비: `app/[game]/tournaments/[id]/lobby/_components/{ParticipantCard,CompactParticipantCard,PortraitParticipantCard}.tsx`, `app/[game]/tournaments/[id]/lobby/page.tsx`
- 경기 흐름: `app/[game]/auction/[id]/page.tsx`, `app/[game]/tournaments/[id]/bracket/page.tsx`
- 홈·앱: `components/home/DashboardContent.tsx`, `components/desktop-shell/home/RoomCardsBlock.tsx`
- 안내: `components/onboarding/{LobbyTour,RoomCreationTour}.tsx`
- 관리자: `components/admin/{DashboardTab,StatsTab,TrendCards}.tsx`, `components/admin/game-scope.tsx`, `components/admin/system/AuditLogsTab.tsx`, `components/admin/users/{UserDetailExtra,user-types}.tsx`
  - `game-scope.tsx` 는 관리자 게임 필터를 없애고 범위를 롤로 고정한다.
- 프로필·설정: `components/profile/UserProfilePage.tsx`, `app/settings/page.tsx`, `app/settings/_components/StreamerSettingsSection.tsx`
- 클랜: `app/clans/{page.tsx,create/page.tsx,[id]/_ClanDetailClient.tsx,[id]/settings/page.tsx}`, `components/clan/ClanViewTabs.tsx`, `app/streamers/page.tsx`
- 훅·상태·도구: `hooks/useMyMatchInProgress.ts`, `stores/{room-store,lobby-store,presence-store,friend-store}.ts`, `lib/{room-size-options,last-game,clan-game}.ts`
  - `clan-game.ts` 의 `ClanGameTitle` 은 `"LOL"` 로 좁힌다.
- 게임 스위처: `components/layout/GameSwitcher.tsx` 를 지우고, `Header.tsx`·`MobileMenu.tsx` 에서도 뺀다. 게임이 하나라서다.

- [ ] **Step 1: 관문 확인 (RED)**
  - Run: `PUBG_GREP apps/web/src`
  - Expected: 결과가 있음
- [ ] **Step 2: 분기를 지운다.** 롤 화면 모양은 바꾸지 않는다. 배그용으로 갈리던 자리는 롤 쪽 결과만 남긴다.
- [ ] **Step 3: 통과 확인**
  - Step 1 명령 → 결과 없음
  - `WEB_TSC`
  - `SMOKE` → `SMOKE OK`
  - 1280·360 캡처를 Task 7 때 캡처와 눈으로 비교해서, 롤 화면이 달라진 곳이 없는지 본다.
- [ ] **Step 4: 커밋**
  - 메시지: `refactor(web): 방·로비·관리자·클랜·프로필 화면의 배그 분기를 지운다`

### Task 13: 게임 타입을 롤 하나로 좁히고 나머지 정리

**Files:**

- Delete: `packages/types/src/{pubg,pubg-scrim,pubg-balance}.ts`, `scripts/pubg-probe.sh`, `docs/features/TODO_pubg_expansion.md`, `docs/features/pubg-match-formats.md`
- Modify:
  - `packages/types/src/index.ts` (export 정리)
  - `packages/types/src/games.ts`
    - `GameTitle = "LOL"`, `GAME_TITLES = ["LOL"]`
    - PUBG 정의와 배그만 쓰던 값(`POINT_LEADERBOARD` 등)을 지운다.
    - 게임 표 구조(`GAMES`, `enabled`, `resultShape`)는 남긴다.
  - `packages/types/src/lobby-stage-path.ts` (스크림 단계)
  - `.github/workflows/deploy.yml:99-100` (`PUBG_API_KEY`·`PUBG_SCRIM_AUTO_COLLECT` 줄). GitHub 시크릿 값은 지우지 않는다.
  - `scripts/socket-inventory.mjs` (`/scrim` 제외), `scripts/test-profile-scope-migrations.mjs` (배그 항목이 있으면 제외)

- [ ] **Step 1: 관문 확인 (RED)**
  - Run: `PUBG_GREP . ':!packages/database' ':!docs/features/2026-12-14-pubg-split-design.md' ':!docs/superpowers/plans/2026-12-14-pubg-split.md' ':!**/CHANGELOG*'`
  - Expected: 결과가 있음
- [ ] **Step 2: 지우고 좁힌다.**
  - `TYPES` 를 돌린다.
  - 컴파일 오류가 나는 곳이 Prisma 의 `GameTitle`(LOL|PUBG)이 앱 타입으로 흘러드는 곳이다. 거기는 `isActiveGameTitle` 이나 `where: { gameTitle: "LOL" }` 로 거른다.
- [ ] **Step 3: 통과 확인**
  - Step 1 명령 → `apps/api/src` 의 이유 주석(Task 10 에서 ledger 에 적은 줄)과 지난 기록을 적은 docs 만 남는다.
    - docs 중 지금 동작을 설명하는 문서는 고친다.
    - 남긴 줄은 모두 ledger 에 적는다.
  - `API_TSC`, `WEB_TSC`, `API_SUITE`, `LINT` → 모두 통과
- [ ] **Step 4: 커밋**
  - 메시지: `refactor: 게임 타입을 롤 하나로 좁히고 배그 설정·스크립트·문서를 지운다`

### Task 14: 2단계 마무리 — 화면 확인과 배포

- [ ] **Step 1: smoke 를 늘린다**
  - 추가할 페이지: `/about`, `/lol/guide`, `/lol/ranking`, `/lol/matches`
  - `WEB_DEV` → `SMOKE` → `SMOKE OK`
  - dev 서버를 끈다.
- [ ] **Step 2: 배포 요청 (멈춤)**
  - 사용자 지시를 받으면 `git rebase origin/main` 한 뒤 `git push origin HEAD:main` 한다.
- [ ] **Step 3: 배포 확인**
  - CD 성공을 확인한다.
  - `curl` 로 확인: `https://labs-nexus.com/api/health` → 200, `/pubg` → 404, `/lol` → 200
  - `docker logs nexus-api --since 15m 2>&1 | grep -iE "can't resolve|error" | head` → 새 DI 오류가 없어야 한다.

---

## 3단계 — DB 정리 (브랜치 `refactor/pubg-split-3-db`)

시작: 2단계가 운영에 반영된 뒤 `git fetch origin && git switch -c refactor/pubg-split-3-db origin/main && SETUP`

### Task 15: 배그 테이블·칸·enum 을 지우는 마이그레이션

**Files:**

- Modify: `packages/database/prisma/schema.prisma`
  - 지울 모델: `PubgAccount`, `PubgTierHistory`, `Scrim`, `ScrimRound`, `ScrimTeamResult`
  - 지울 enum: `PubgPlatform`, `PubgTierSource`, `PubgGameMode`, `ScrimStatus`, `ScrimRoundStatus`
  - 지울 필드: `Room.pubgPlatform`, `Room.pubgGameMode`, `Room.scrim`, `Team.scrimResults`, `User.pubgAccounts`
  - `enum GameTitle` 위에 주석을 단다: "PUBG 는 RoomOutcome 과거 기록·가드로 남은 행 때문에 남긴다. 앱은 LOL 만 받는다"
- Create: `packages/database/prisma/migrations/<YYYYMMDD>_drop_pubg/migration.sql` (날짜는 작성일)
- Create(커밋 안 함): `$WS/verify-pubg-drop.sh`

**`migration.sql` 순서** (테이블·컬럼 이름은 스키마의 `@@map`·`@map` 으로 확인한다):

```sql
-- 1) 데이터 정리 — 드롭보다 먼저, 가드를 둔다
-- 글이 없는 배그 게시판만 지운다 (글이 있으면 남긴다: posts.boardId 가 SetNull 이라 글이 고아가 된다)
DELETE FROM "boards" b WHERE b."gameTitle" = 'PUBG'
  AND NOT EXISTS (SELECT 1 FROM "posts" p WHERE p."boardId" = b."id");
-- 배그 방은 지운다 (끝나면 지워지는 행이고, 기록은 RoomOutcome 에 있다). 하위 행은 onDelete 규칙대로
DELETE FROM "rooms" WHERE "gameTitle" = 'PUBG';
-- 스트리머의 게임 목록에서 배그를 뺀다
UPDATE "streamer_profiles" SET "games" = array_remove("games", 'PUBG'::"GameTitle")
  WHERE 'PUBG'::"GameTitle" = ANY("games");
-- 배그 클랜은 건드리지 않는다 (12-14 기준 0개, 있으면 관리자가 본다)
-- 2) 아래는 prisma migrate diff 결과(스키마 → 스키마, --script)를 그대로 붙인다
```

드롭 SQL 은 Prisma 7 의 `migrate diff` 로 만든다. 플래그는 `pnpm exec prisma migrate diff --help` 로 확인한다.

- 비교 대상: `git show origin/main:packages/database/prisma/schema.prisma > "$WS/schema.before.prisma"` 와 새 스키마
- 확인할 것:
  - `DROP TABLE` 이 5개다.
  - `rooms` 에서 컬럼 2개를 지운다.
  - `DROP TYPE` 이 5개다.
  - 그 밖의 테이블이나 `GameTitle` 을 건드리는 줄이 없다.

**`verify-pubg-drop.sh`:**

1. 임시 Postgres 를 띄운다.
   - `docker run -d --name pubg-drop-verify-$$ --memory 1g -p 127.0.0.1:55439:5432 -e POSTGRES_PASSWORD=verify postgres:16-alpine`
   - `pg_isready` 가 될 때까지 기다린다. compose 는 쓰지 않는다. 운영 컨테이너·네트워크 이름과 겹치지 않는다.
2. `DATABASE_URL=postgresql://postgres:verify@127.0.0.1:55439/postgres` 로 둔다. 새 마이그레이션 폴더를 `$WS` 로 잠시 옮기고 `pnpm --filter @nexus/database exec prisma migrate deploy` 를 돌린다. 기존 이력만 적용된다.
3. `docker exec … psql` 로 가드 경로 데이터를 넣는다. 필수 컬럼은 스키마를 보고 채운다.
   - 사용자 1명
   - 글 있는 배그 게시판 1개(글 1개), 빈 배그 게시판 1개, 롤 게시판 1개
   - 배그 클랜 1개(만든 사람이 멤버)
   - 배그 방 1개, 롤 방 1개
   - 스트리머 2명: `games={LOL,PUBG}`, `{PUBG}`
   - `RoomOutcome` 배그 행 1개
   - `pubg_accounts` 1행
4. 새 마이그레이션을 제자리로 돌리고 다시 `migrate deploy` 한다.
5. `psql -tAc` 로 확인한다. 하나라도 틀리면 `exit 1`, 다 맞으면 `VERIFY OK` 를 찍는다.
   - 배그 테이블 5개가 없다: `to_regclass('public.pubg_accounts') IS NULL` 등
   - `rooms` 에 `pubgPlatform`·`pubgGameMode` 컬럼이 없다(`information_schema.columns`)
   - 글 있는 배그 게시판은 있고, 빈 배그 게시판은 없고, 롤 게시판은 있다
   - 배그 클랜은 있다
   - 배그 방은 없고, 롤 방은 있다
   - 스트리머는 `{LOL}` 과 `{}` 가 됐다
   - `RoomOutcome` 배그 행이 있다
   - `enum_range(NULL::"GameTitle")` 에 PUBG 가 있다
6. `trap` 으로 끝날 때 `docker rm -f` 한다.

- [ ] **Step 1: 실패 확인 (RED)**
  - 스크립트를 쓴 뒤, 새 마이그레이션 없이 돌린다(4번 단계는 건너뛴다).
  - Run: `bash "$WS/verify-pubg-drop.sh"`
  - Expected: FAIL (배그 테이블이 있다)
- [ ] **Step 2: 스키마를 고치고, `migrate diff` 로 드롭 SQL 을 만들어 가드 SQL 뒤에 붙인다.**
- [ ] **Step 3: 통과 확인**
  - Run: `bash "$WS/verify-pubg-drop.sh"` → `VERIFY OK`
  - `docker ps -a --filter name=pubg-drop-verify` → 아무것도 없어야 한다
- [ ] **Step 4: 생성 클라이언트·타입 확인**
  - Run: `scripts/dev-capped.sh pnpm db:generate`, `API_TSC`, `WEB_TSC`, `API_SUITE`, `LINT` → 모두 통과
- [ ] **Step 5: 커밋**
  - `git add` 대상: 스키마와 마이그레이션 폴더
  - 메시지: `refactor(db): 배그 전용 테이블·칸·enum 을 지운다 (가드된 데이터 정리 포함)`

### Task 16: 3단계 배포 — 백업을 확인한 뒤

- [ ] **Step 1: 백업 (멈춤, 사용자 실행)**
  - 운영 DB 를 읽는 일이라 사용자에게 실행을 요청한다:
    - `! /home/haru/projects/nexus/scripts/ops/nexus-backup.sh`
    - `! /home/haru/projects/nexus/scripts/ops/verify-backup-restore.sh`
  - Expected: 백업이 OK 로 끝나고 복원 검증도 통과
  - 서버 이전 뒤라면 같은 스크립트를 새 서버에서 돌린다.
- [ ] **Step 2: 배포 요청 (멈춤)**
  - 되돌릴 수 없는 변경이라고 다시 알리고, 지시를 받으면 `git rebase origin/main` 한 뒤 `git push origin HEAD:main` 한다.
- [ ] **Step 3: 배포 확인**
  - CD 성공을 확인한다.
  - `https://labs-nexus.com/api/health` → 200
  - `docker logs nexus-api 2>&1 | grep -E "drop_pubg|migrations? (have been )?applied|All migrations"` → 이번 마이그레이션이 적용된 기록이 있어야 한다
  - 공개 API: `/api/clans?gameTitle=LOL`·`/api/boards?gameTitle=LOL` → 200, 롤 데이터 수가 Task 7 때와 같다
  - 사용자에게 두 가지를 요청한다:
    - 관리자 화면에서 남은 배그 클랜·게시판 수 확인
    - 롤 방 하나 만들어 보기
