# 게임 종료 즉시 결과 재생 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 데스크톱 앱이 롤 클라이언트 결과창(EOG)을 보내면 방송 오버레이가 승패 입력 직후 MVP·ACE·스코어보드를 재생한다(공식 기록은 건드리지 않음).

**Architecture:** `nexus-lcu` 가 EOG 이벤트를 정규화해 `LcuState.eog` 에 두고, 앱 본체가 PC 열쇠로 `POST /api/desktop/eog` 에 보낸다. API 는 경기를 찾아 `Match.provisionalResult` 에 결과 장면 모양 그대로 저장하고 오버레이에 알린다. `riotResult()` 는 수집 전이면 임시 결과를 돌려주고, `ResultSequence` 는 임시 결과일 때 「게임 흐름」 단계를 건너뛴다.

**Tech Stack:** Rust(nexus-lcu, src-tauri), NestJS + Prisma 7, Next.js 16.

**Spec:** `docs/features/2026-12-07-instant-result-design.md`

## Global Constraints

- 앱 결과는 방송용 임시 결과만 — `Match` 공식 칸(`winnerId`·`mvpUserId`·`aceUserId`·`dataCollected`·`riotMatchId`)·`MatchParticipant`·메달을 쓰지 않는다. 새 칸은 `Match.provisionalResult Json?` 하나.
- 사설방 게임만 보낸다. 게임 메모리 읽기·클라이언트 조작 없음(Vanguard·Riot 정책).
- 먼저 온 결과만 쓴다. `dataCollected` 판은 무시.
- MVP·ACE 는 `apps/api/src/modules/match/auto-mvp.util.ts` 의 `pickMvpAce` 그대로.
- 결과 장면 시간 `RESULT_SCENE_MS = 22_000`(broadcast.service). 늦게 온 결과는 그 방에 IN_PROGRESS 경기가 없을 때만 `replay-result` 큐.
- 경기 찾기 창: IN_PROGRESS 또는 `completedAt` 30분 이내 COMPLETED, 로스터 puuid 과반(≥ 결과창 puuid 수의 절반 초과) 겹침.
- 테스트 명령: API `cd apps/api && DISCORD_BOT_TOKEN= RIOT_API_KEY= ../../scripts/dev-capped.sh pnpm test --maxWorkers=2 --silent <경로>`, Rust `cd apps/desktop && ../../scripts/dev-capped.sh ~/.cargo/bin/cargo test`.
- 커밋 전 lint(prettier·eslint·cargo fmt), 작업 단위 커밋, 한글 주석. 푸시는 이 브랜치(`feat/live-draft-overlay`)에만(사용자 허락 범위).

## Review Focus

1. **결과창이 승패 입력보다 먼저 도착** — 경기가 아직 IN_PROGRESS 여도 저장되고, 승패 입력 순간 결과 장면이 임시 결과로 재생돼야 한다. → Task 2 `IN_PROGRESS 경기에도 저장`.
2. **같은 방 다음 경기가 이미 시작** — 지난 판 결과가 늦게 와도 `replay-result` 를 보내지 않는다. → Task 2 `다음 경기 진행 중이면 다시 재생 안 함`.
3. **넥서스 계정 없는 참가자(용병) 섞임** — 과반 판정은 결과창 puuid 기준, MVP 자리가 계정 없는 사람이면 비운다(`pickMvpAce` 규칙). → Task 2 `계정 없는 1위는 MVP 비움`.
4. **진영 매핑** — 결과창 팀(100/200)이 아니라 로스터 스냅샷 팀 → 경기 블루 진영(`blueSideTeamId`)으로 블루/레드를 정한다. → Task 2 `블루 진영 팀이 blue 로`.
5. **랭크·일반 게임 결과창** — 사설방이 아니면 앱이 보내지 않는다. → Task 1 `normalizes_only_custom_eog`.

---

### Task 1: nexus-lcu — 결과창 정규화

**Files:**

- Create: `apps/desktop/crates/nexus-lcu/src/eog.rs`, `tests/fixtures/eog_custom.json`, `tests/eog_normalize.rs`
- Modify: `src/lib.rs`, `src/wamp.rs`, `src/state.rs`

**Interfaces:**

- Produces:
  ```rust
  pub struct EogPlayer { puuid: Option<String>, game_name: Option<String>, tag_line: Option<String>, champion_name: String,
                         kills: u32, deaths: u32, assists: u32, damage_to_champions: u64, gold_earned: u32, cs: u32, items: Vec<u32> }
  pub struct EogTeam { is_winning: bool, players: Vec<EogPlayer> }
  pub struct EogResult { game_id: i64, game_length_seconds: u32, teams: Vec<EogTeam> }   // serde camelCase
  pub fn normalize_eog(block: &serde_json::Value) -> Option<EogResult>; // 사설방이 아니면(None) — block 의 gameMode/queueType 사설방 표시 기준
  WampEvent::EndOfGame(Option<serde_json::Value>)   // "OnJsonApiEvent_lol-end-of-game_v1_eog-stats-block"
  LcuState.eog: Option<EogResult>  // apply 가 is_custom 일 때만 채움
  ```
- 결과창 필드(공개 형식): `gameId`, `gameLength`, `teams[].isWinningTeam`, `teams[].players[]` 의 `puuid`·`riotIdGameName`·`riotIdTagLine`·`championName`·`stats.{CHAMPIONS_KILLED,NUM_DEATHS,ASSISTS,TOTAL_DAMAGE_DEALT_TO_CHAMPIONS,GOLD_EARNED,MINIONS_KILLED,NEUTRAL_MINIONS_KILLED}`·`items`. 사설방 표시: `queueType == ""` 또는 `gameMode` 와 함께 `isCustomGame == true`(있으면 우선).

- [ ] Step 1: 고정 데이터(사설방 5:5, 블루 승) + 테스트 `normalizes_custom_eog`(팀 2·선수 5, 첫 선수 KDA·cs=미니언+정글몹, gameId), `normalizes_only_custom_eog`(isCustomGame false → None), `subscribes_four_events`(구독 메시지 4개), `eog_stored_only_in_custom`(LcuState: 사설방 로비 → eog Some, 아니면 None) — 실행해 실패 확인.
- [ ] Step 2: 구현 → PASS, clippy·fmt. 기존 `subscribes_three_events` 는 4개로 갱신(규칙 변경).
- [ ] Step 3: 커밋 `feat(desktop): 롤 결과창(게임 종료) 정규화`.

### Task 2: API — 임시 결과 받기·저장·알림

**Files:**

- Modify: `packages/database/prisma/schema.prisma` (Match `provisionalResult Json?`), Create migration `20261208_match_provisional_result`
- Create: `apps/api/src/modules/desktop/desktop-eog.service.ts`, `desktop-eog.service.spec.ts`, `dto/eog.dto.ts`
- Modify: `desktop.controller.ts`(`POST /desktop/eog`, `@Throttle 30/분`), `desktop.module.ts`(MatchModule import — gateway), `broadcast.service.ts`(`export const RESULT_SCENE_MS`, `riotResult` 폴백), `broadcast-result.spec.ts`

**Interfaces:**

- Consumes: Task 1 `EogResult` JSON(camelCase), `DesktopDeviceGuard`(`req.desktopDevice.userId`), `pickMvpAce`, `MatchGateway.emitMatchResult(matchId, {winnerId})`, `MatchGateway.emitBroadcastCue(roomId, {type:"replay-result"})`.
- Produces: `DesktopEogService.record(ownerUserId: string, eog: EogDto): Promise<{ matched: boolean; matchId?: string }>`; 저장 모양 = `riotResult()` 반환형 + `{ provisional: true, source: "client", receivedAt: ISO }` (riotMatchId null, 팀 오브젝트 0, players 는 라인 순서 대신 결과창 순서).

- [ ] Step 1: 실패 테스트(prisma 목):
  - `방장·참가자의 IN_PROGRESS 경기에도 저장` / `30분 넘은 COMPLETED 는 무시(matched:false)`
  - `로스터 puuid 과반 안 겹치면 무시` / `dataCollected·이미 임시 결과 있으면 덮어쓰지 않음`
  - `블루 진영 팀이 blue 로`(blueSideTeamId 와 스냅샷 teamIdSnapshot 으로 매핑)
  - `MVP·ACE — 이긴 팀 1위·진 팀 1위`, `계정 없는 1위는 MVP 비움`
  - `저장 뒤 match-result 알림`, `22초 지난 뒤 도착 + 진행 중 경기 없음 → replay-result`, `다음 경기 진행 중이면 다시 재생 안 함`
  - broadcast-result.spec: `수집 전이고 임시 결과가 있으면 provisional 로 돌려준다`
- [ ] Step 2: 실패 확인 → 마이그레이션·구현 → PASS. 일회용 postgres 로 마이그레이션 2회 확인.
- [ ] Step 3: lint·tsc, 커밋 `feat(api): 데스크톱 앱 결과창을 방송용 임시 결과로 저장하고 오버레이에 알림`.

### Task 3: 오버레이 — 임시 결과 재생

**Files:**

- Create: `apps/web/src/app/broadcast/[token]/_components/result-timeline.ts`
- Modify: `ResultSequence.tsx`(TIMELINE → `resultTimeline(provisional)`, 스코어보드 오브젝트 칸 숨김)

**Interfaces:**

- Produces: `resultTimeline(provisional: boolean): { stage: Stage; at: number }[]` — 공식: 기존 5단계 그대로. 임시: `win 0 → mvp 3000 → ace 6000 → board 9000`.

- [ ] Step 1: 확인 스크립트(`node` 타입 제거 실행)로 `resultTimeline(true)` 에 flow 없음·시작 0·오름차순, `resultTimeline(false)` 기존과 같음 — 실패 확인 → 구현 → 통과.
- [ ] Step 2: lint·tsc, 커밋 `feat(web): 임시 결과로 결과 장면을 재생할 때 게임 흐름 단계 건너뛰기`.

### Task 4: 앱 본체 — 결과창 보내기

**Files:**

- Create: `apps/desktop/src-tauri/src/eog_sender.rs`
- Modify: `main.rs`(spawn)

**Interfaces:**

- Consumes: Task 1 `LcuState.eog`, `device_key::load()`, `window::site_url()`.
- Produces: `eog_sender::spawn(app: AppHandle, lcu: watch::Receiver<LcuState>)` — 새 `game_id` 의 eog 가 생기면 한 번 `POST /api/desktop/eog`(`Authorization: Device <열쇠>`, 10초 타임아웃, 실패 시 30초 뒤 1회 재시도). 짝 없으면 보내지 않음.

- [ ] Step 1: 구현, `cargo fmt`, 순수 크레이트 테스트 재실행.
- [ ] Step 2: 커밋 `feat(desktop): 게임이 끝나면 결과창을 넥서스로 보내기`, 브랜치 푸시 → 윈도우 CI 통과 확인.
