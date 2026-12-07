# 넥서스 데스크톱 1단계(기본 앱) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 넥서스 사이트를 통째로 띄우고, 트레이에 상주하며, PC 열쇠로 서버와 이야기하고, 롤 클라이언트(LCU)를 읽어 정규화하는 윈도우 앱(타우리)과 그에 필요한 API·웹 변경을 만든다.

**Architecture:** 서버에 `DesktopDevice`(PC 열쇠) 모듈을 추가하고, 웹은 `window.nexusDesktop` 다리가 있으면 광고를 끄고 짝 맺기·상태 표시를 한다. 앱은 `apps/desktop` 의 Cargo 작업공간: 순수 로직 크레이트 `nexus-lcu`(리눅스에서 테스트 가능) + 타우리 앱 크레이트 `nexus-desktop`(윈도우 CI 에서만 빌드).

**Tech Stack:** NestJS 12 + Prisma 7, Next.js 16, Rust stable + Tauri 2 (`tauri-plugin-single-instance`, `-autostart`, `-deep-link`, `-updater`, `-opener`), `tokio-tungstenite`(rustls), `reqwest`(rustls), `keyring`, `serde_json`.

**Spec:** `docs/features/2026-12-07-nexus-desktop-design.md` (3단계 문서 `docs/features/2026-12-07-live-draft-overlay-design.md` 의 `LiveDraftState` 형식 참조)

## Global Constraints

- 운영 사이트 주소: `https://labs-nexus.com` (앱 빌드 설정값 `NEXUS_SITE_URL`, 기본값 이 주소). API 는 `https://labs-nexus.com/api`.
- 윈도우 전용. 앱은 **읽기만** 한다 — LCU 에 GET·구독 외 요청 금지.
- 페이지(웹뷰)에 LCU 직접 호출 통로를 주지 않는다. 다리는 `version/status/onStatus/pair/unpair/openExternal/setAutostart/getAutostart` 만.
- 다리는 `https://labs-nexus.com` 출처에서만 열린다.
- PC 열쇠 형식 `nxd_` + 32바이트 base64url, 서버엔 SHA-256 해시만(`hashBroadcastToken` 재사용). 헤더 `Authorization: Device <열쇠>`.
- `DesktopDevice.userId` 는 `onDelete: Cascade`.
- 코드 주석 한글, 커밋 메시지 한글, UI 문구 한글.
- 커밋 전 lint(prettier) 필수. 작업 단위 커밋. **푸시는 사용자 명시 요청 시에만** — 윈도우 CI 빌드가 필요한 Task 6~8 은 브랜치 푸시 허락을 받고 진행.
- 운영 호스트: dev compose·`next build` 금지, 무거운 명령은 `scripts/dev-capped.sh`, dev 서버는 `pnpm dev`(포트 3010)만. `apps/web/next-env.d.ts` 부수 변경은 커밋 전 되돌림.
- API 테스트: `cd apps/api && DISCORD_BOT_TOKEN= RIOT_API_KEY= ../../scripts/dev-capped.sh pnpm test --maxWorkers=2 --silent <경로>` (`--` 붙이지 않음).
- Rust: 이 호스트엔 `nexus-lcu` 만 `../../scripts/dev-capped.sh cargo test -p nexus-lcu` 로 돌린다(rustup 은 사용자 홈에 설치). 타우리 크레이트는 여기서 빌드하지 않는다.
- `apps/desktop` 에는 `package.json` 을 두지 않는다 → pnpm 작업공간·turbo·Docker 빌드에 안 걸린다.
- 새 웹 화면은 360px·PC 확인, 왼쪽 강조 막대 금지, 폰 보더리스 규칙(CLAUDE.md).

## Review Focus

1. **앱 설치 전부터 이미 로그인된 상태**로 앱을 처음 열 때 — 로그인 이벤트가 없어도 짝 맺기가 일어나야 한다. → Task 3 의 「이미 로그인된 상태로 열면 짝 맺기」 확인.
2. **밴픽 도중 롤 클라이언트 재시작**(포트·비밀번호 바뀜) — 재접속 때마다 자격 정보를 새로 읽어야 한다(캐시 금지). → Task 5 `reconnect_rereads_credentials` 테스트.
3. **계정 바꾸기·서버 불통 중 로그아웃** — A 로그아웃 → B 로그인 시 A 열쇠 폐기·B 새 짝. 서버가 안 받아도 로컬 `unpair()` 는 반드시 실행. → Task 3 확인 항목.
4. **넥서스 밖 페이지(디스코드 로그인 화면 등)에 다리 노출** — 허용 출처가 아니면 `window.nexusDesktop` 이 없어야 하고, 넥서스로 가는 `window.open` 은 앱 안에 남아야 한다. → Task 6 `classify_navigation` 테스트 + 수동 확인.
5. **다른 PC·설정에서 열쇠를 끊음** — 본체가 `/desktop/me` 에서 401 을 받으면 보관함을 비우고 `paired=false`, 다음에 창을 열면 사이트가 다시 짝 맺기. → Task 1 가드 테스트 + Task 7 `handle_me_response` 테스트.

---

### Task 1: API — PC 열쇠(DesktopDevice) 모듈

**Files:**

- Modify: `packages/database/prisma/schema.prisma` (User 에 `desktopDevices DesktopDevice[]`, 새 모델)
- Create: `packages/database/prisma/migrations/20261208_desktop_devices/migration.sql`
- Create: `apps/api/src/modules/desktop/desktop.module.ts`, `desktop.service.ts`, `desktop.controller.ts`, `desktop-device.guard.ts`, `dto/issue-device.dto.ts`
- Create: `apps/api/src/modules/desktop/desktop.service.spec.ts`, `desktop-device.guard.spec.ts`
- Modify: `apps/api/src/app.module.ts` (imports 에 `DesktopModule`)

**Interfaces:**

- Produces (HTTP):
  - `POST /api/desktop/devices` (JwtAuthGuard) body `{ name: string(≤64), appVersion: string(≤32) }` → `{ id, key, name, createdAt }` (`key` 원문은 여기서만)
  - `GET /api/desktop/devices` (JwtAuthGuard) → `{ id, name, appVersion, createdAt, lastSeenAt }[]` (끊긴 것 제외, 최근 접속순)
  - `DELETE /api/desktop/devices/:id` (JwtAuthGuard) → `{ ok: true }` (남의 것이면 404)
  - `GET /api/desktop/me` (DesktopDeviceGuard) → `{ deviceId, userId, username }`
- Produces (코드): `DesktopService.authenticate(rawKey: string): Promise<{ id: string; userId: string } | null>` — 끊긴 열쇠는 null, 성공 시 `lastSeenAt` 갱신(1분 이내 재갱신 생략). `DesktopDeviceGuard` 는 성공 시 `request.desktopDevice = { id, userId }`. 3·4단계가 이 가드를 쓴다.

모델:

```prisma
/// 넥서스 데스크톱 앱이 깔린 PC 하나의 열쇠 (2026-12-08). 원문은 발급 때만, 저장은 해시.
model DesktopDevice {
  id         String    @id @default(cuid())
  userId     String
  user       User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  name       String
  keyHash    String    @unique
  appVersion String?
  createdAt  DateTime  @default(now())
  lastSeenAt DateTime?
  revokedAt  DateTime?

  @@index([userId])
  @@map("desktop_devices")
}
```

- [ ] **Step 1: 서비스 실패 테스트 작성** (`desktop.service.spec.ts`, prisma 목 — 기존 `room.service.spec.ts` 의 목 방식을 따른다)
  - `issueDevice` → 반환 `key` 가 `/^nxd_[A-Za-z0-9_-]{43}$/`, `create` 에 들어간 `keyHash === hashBroadcastToken(key)`, 원문은 저장 안 됨.
  - `authenticate("nxd_틀림")` → null. 끊긴(`revokedAt` 있음) 열쇠 → null. 정상 → `{ id, userId }` 이고 `lastSeenAt` 갱신 호출.
  - `revokeDevice(userId, 남의id)` → `NotFoundException`.
  - `listDevices` → `where: { userId, revokedAt: null }`, `orderBy: [{ lastSeenAt: "desc" }]`.
- [ ] **Step 2: 실패 확인** — `cd apps/api && DISCORD_BOT_TOKEN= RIOT_API_KEY= ../../scripts/dev-capped.sh pnpm test --maxWorkers=2 --silent src/modules/desktop` → 모듈 없음으로 FAIL.
- [ ] **Step 3: 스키마·마이그레이션** — 위 모델 추가, `migration.sql` 은 테이블·unique·index·FK(ON DELETE CASCADE) 생성. `pnpm --filter @nexus/database db:generate`.
- [ ] **Step 4: 서비스·DTO·컨트롤러·가드·모듈 구현** — 열쇠 생성 `"nxd_" + randomBytes(32).toString("base64url")`. 가드: 헤더가 `Device ` 로 시작하지 않거나 `authenticate` 가 null 이면 `UnauthorizedException("데스크톱 앱 연결이 끊겼습니다.")`.
- [ ] **Step 5: 가드 테스트** (`desktop-device.guard.spec.ts`) — 헤더 없음/`Bearer x`/끊긴 열쇠 → 401, 정상 → `request.desktopDevice` 채움. 실행해 PASS.
- [ ] **Step 6: 마이그레이션 검증** — 일회용 postgres(`docker run --rm`)에 `prisma migrate deploy` 두 번(멱등) 확인 후 컨테이너 정리. 운영 compose 는 건드리지 않는다.
- [ ] **Step 7: 전체 테스트·lint·커밋** — desktop 테스트 PASS, `pnpm --filter api lint` 통과 후
      `git add packages/database/prisma/schema.prisma packages/database/prisma/migrations/20261208_desktop_devices apps/api/src/modules/desktop apps/api/src/app.module.ts`
      `git commit -m "feat(api): 데스크톱 앱 PC 열쇠 발급·목록·끊기와 열쇠 인증 가드"`

### Task 2: 웹 — 다리 감지, 광고 끄기, 머리글 롤 연결 표시

**Files:**

- Create: `apps/web/src/lib/desktop.ts`, `apps/web/src/hooks/useDesktopBridge.ts`, `apps/web/src/components/layout/DesktopLcuStatus.tsx`
- Modify: `apps/web/src/components/analytics/ThirdPartyScripts.tsx`, `apps/web/src/components/ads/AdSlot.tsx`, `apps/web/src/components/layout/Header.tsx`

**Interfaces:**

- Produces (`lib/desktop.ts`):
  ```ts
  export type LcuConnection = "searching" | "connected" | "disconnected";
  export interface DesktopStatus {
    paired: boolean;
    lcu: LcuConnection;
    phase: string | null;
  }
  export interface NexusDesktopBridge {
    version(): Promise<string>;
    status(): Promise<DesktopStatus>;
    onStatus(cb: (s: DesktopStatus) => void): () => void;
    pair(key: string): Promise<void>;
    unpair(): Promise<void>;
    openExternal(url: string): Promise<void>;
    setAutostart(on: boolean): Promise<void>;
    getAutostart(): Promise<boolean>;
  }
  export function getDesktopBridge(): NexusDesktopBridge | null; // window.nexusDesktop 또는 null
  ```
- Produces (`useDesktopBridge.ts`): `useDesktopBridge(): { ready: boolean; bridge: NexusDesktopBridge | null; status: DesktopStatus | null }` — 서버 렌더·첫 렌더는 `ready=false`(하이드레이션 불일치 방지), 마운트 후 판별·`onStatus` 구독.

- [ ] **Step 1: 구현** — `ThirdPartyScripts`: `ready` 전이거나 `bridge` 가 있으면 `AdSenseScript` 를 넣지 않음(GA·동의 배너는 유지). `AdSlot`: `bridge` 가 있으면 `null` 반환(자리째 숨김). `DesktopLcuStatus`: 앱 안에서만, `connected` 「롤 연결됨」(초록 점) / 그 밖 「롤 대기 중」(회색 점), `Header` 의 `BgmToggle` 옆, 폰에선 숨김(`hidden sm:flex`).
- [ ] **Step 2: 브라우저 회귀 확인** — `pnpm dev:status` 확인 후 `pnpm dev`, Playwright(`LD_LIBRARY_PATH=/home/haru/comfy-work/pwlibs/libs/usr/lib/x86_64-linux-gnu`)로 `http://localhost:3010/` :
  - 다리 없음 → `script#adsense-loader` 존재, 머리글에 「롤」 표시 없음.
  - `page.addInitScript` 로 가짜 `window.nexusDesktop`(status `{paired:true,lcu:"connected",phase:"Lobby"}`) 주입 → `script#adsense-loader` 없음, 광고 칸 없음, 「롤 연결됨」 보임. 1920px·360px 스크린샷.
- [ ] **Step 3: lint·커밋** — `next-env.d.ts` 되돌림, `pnpm --filter web lint` 후
      `git commit -m "feat(web): 데스크톱 앱 안에서는 광고를 끄고 머리글에 롤 연결 상태 표시"` (위 파일만 add)

### Task 3: 웹 — 짝 맺기 흐름과 설정 「데스크톱 앱」 칸

**Files:**

- Modify: `apps/web/src/lib/api-client.ts` (`desktopApi` 추가)
- Create: `apps/web/src/components/desktop/DesktopPairing.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx` (`<DesktopPairing />` 마운트)
- Modify: `apps/web/src/stores/auth-store.ts` (`logout` 에 데스크톱 정리)
- Create: `apps/web/src/app/settings/_components/DesktopAppSection.tsx`; Modify: `apps/web/src/app/settings/page.tsx` (`BroadcastTokenSection` 근처)

**Interfaces:**

- Consumes: Task 1 HTTP, Task 2 `useDesktopBridge`.
- Produces: `desktopApi.issueDevice({ name, appVersion })`, `desktopApi.listDevices()`, `desktopApi.revokeDevice(id)`; 로컬 저장 키 `nexus.desktop.deviceId`(현재 PC 의 기기 id — 로그아웃 시 서버에서 끊을 대상).

- [ ] **Step 1: 구현**
  - `DesktopPairing`: `bridge` 와 인증된 `user` 가 둘 다 있고 `status.paired === false` 면 `issueDevice({ name: "Windows PC", appVersion: await bridge.version() })` → `bridge.pair(key)` → `localStorage["nexus.desktop.deviceId"]=id`. 계정이 바뀌었으면(저장된 사용자 id ≠ 현재) 먼저 이전 기기 끊고 `unpair` 후 다시. 실패는 조용히 콘솔 경고(다음 로드에 재시도).
  - `logout`: 다리가 있으면 `revokeDevice(저장된 id)` 를 시도하되 실패해도 `bridge.unpair()` 와 저장값 삭제는 **반드시** 실행(Review Focus 3).
  - `DesktopAppSection`: 연결된 PC 목록(이름·마지막 접속·「끊기」), 앱 안이면 「윈도우 켤 때 자동 실행」 스위치(`get/setAutostart`), 앱 밖이면 「데스크톱 앱 받기」 링크(`/download`).
- [ ] **Step 2: Playwright 확인** (가짜 다리 + 로그인 흉내는 기존 메모리 「폰은 보더리스」의 로그인 화면 흉내법을 따른다)
  - 이미 로그인된 상태로 열면(로그인 이벤트 없음) `pair` 가 한 번 불린다(Review Focus 1).
  - `paired:true` 면 `issueDevice` 를 부르지 않는다.
  - 로그아웃 시 `revokeDevice` 가 500 이어도 `unpair` 가 불린다.
  - 설정 칸 360px·PC 스크린샷.
- [ ] **Step 3: lint·커밋** — `git commit -m "feat(web): 데스크톱 앱 자동 짝 맺기와 설정의 연결된 PC 관리"`

### Task 4: 웹 — 다운로드 페이지 `/download`

**Files:**

- Create: `apps/web/src/app/download/page.tsx`
- Modify: `apps/web/src/components/analytics/ThirdPartyScripts.tsx` 변경 없음(공개 화면, 광고 허용)

- [ ] **Step 1: 구현** — 내용: 앱이 하는 일(내전 밴픽 정찰·방송 밴픽·사이트 전체, 「롤 클라이언트는 읽기만 합니다」), 설치 버튼(`https://github.com/mintscrew-bar/project_nexus/releases/latest` — 최신 설치 파일 직접 링크는 Release 자산명 `Nexus_x64-setup.exe` 기준 `/releases/latest/download/Nexus_x64-setup.exe`), 「Windows의 PC 보호」 경고 넘기는 법(추가 정보 → 실행), 윈도우 10/11 전용 안내. 메타데이터 title「넥서스 데스크톱 앱 받기」.
- [ ] **Step 2: Playwright 확인** — `/download` 360px·1920px 스크린샷, 버튼 href 확인.
- [ ] **Step 3: lint·커밋** — `git commit -m "feat(web): 데스크톱 앱 다운로드 페이지"`

### Task 5: Rust — `nexus-lcu` 순수 로직 크레이트

**Files:**

- Create: `apps/desktop/Cargo.toml` (작업공간: `crates/nexus-lcu`, `src-tauri`), `apps/desktop/.gitignore`(`target/`)
- Create: `apps/desktop/crates/nexus-lcu/Cargo.toml`, `src/lib.rs`, `src/credentials.rs`, `src/wamp.rs`, `src/draft.rs`, `src/state.rs`
- Create: `apps/desktop/crates/nexus-lcu/tests/fixtures/*.json`, `tests/draft_normalize.rs`

**Interfaces:**

- Produces:
  ```rust
  pub struct LcuCredentials { pub port: u16, pub password: String }
  pub fn parse_cmdline(cmdline: &str) -> Option<LcuCredentials>;   // --app-port=, --remoting-auth-token=
  pub fn parse_lockfile(contents: &str) -> Option<LcuCredentials>; // name:pid:port:password:protocol
  pub enum WampEvent { GameflowPhase(String), ChampSelectSession(Option<serde_json::Value>), Lobby(Option<serde_json::Value>) }
  pub fn parse_wamp_message(text: &str) -> Option<WampEvent>;      // [8, "OnJsonApiEvent_...", {uri, eventType, data}], eventType "Delete" → None 데이터
  pub fn subscribe_messages() -> Vec<String>;                      // [5,"OnJsonApiEvent_lol-gameflow_v1_gameflow-phase"] 등 3개
  // LiveDraftState / LiveDraftSide / LiveDraftPlayer — 3단계 문서 TS 형식과 같은 필드(serde camelCase)
  pub fn normalize_session(session: &serde_json::Value, now_ms: i64) -> Option<LiveDraftState>;
  pub struct LcuState { pub connection: LcuConnection, pub phase: Option<String>, pub is_custom: bool, pub draft: Option<LiveDraftState> }
  pub enum LcuConnection { Searching, Connected, Disconnected }   // serde 소문자
  impl LcuState { pub fn apply(&mut self, ev: WampEvent, now_ms: i64) -> bool /* 바뀌었으면 true */ }
  pub trait CredentialSource { fn read(&self) -> Option<LcuCredentials>; } // 프로세스 인자 → lockfile
  pub struct Reconnector; // 접속 시도마다 source.read() 를 새로 부른다 — 자격 정보를 들고 있지 않는다
  impl Reconnector { pub fn next_attempt(&mut self, source: &impl CredentialSource) -> Option<LcuCredentials>; }
  ```
- 정규화 규칙(스펙 값): 진영은 각 칸의 `team`(1=blue, 2=red). 밴은 `actions` 중 `type=="ban" && completed` 를 진영별 순서대로 5칸(빈 칸 None). 확정 픽 = 칸의 `championId`(0 이면 None), 선택 중 = `championPickIntent`(0 이면 None). `isActing` = `isInProgress && !completed` 인 action 의 `actorCellId`. `actingType` 은 그 action 의 type. `timeLeftMs` = `timer.adjustedTimeLeftInPhase`, `sentAt` = now_ms. `phase` = `timer.phase` 매핑(`PLANNING`/`BAN_PICK`/`FINALIZATION`, 그 밖은 `BAN_PICK`). 게임 흐름 `GameStart`/`InProgress` → 저장된 draft 의 phase 를 `GAME_STARTING`, `Lobby`/`None` → draft 를 `ENDED` 로 바꾼 뒤 다음 세션 이벤트에서 비움. `is_custom` = 로비 `gameConfig.isCustom`.

- [ ] **Step 0: 툴체인** — `curl https://sh.rustup.rs -sSf | sh -s -- -y --profile minimal` (사용자 홈, sudo 불필요).
- [ ] **Step 1: 실패 테스트 작성** — 고정 데이터 `champ_select_mid_pick.json`(1차 밴 3+3, 레드 3픽 선택 중 — 설계 시안과 같은 상황, 공개 LCU 세션 형식으로 손으로 작성), `champ_select_spectator.json`(`myTeam` 이 비고 `theirTeam`/관전 필드만 있는 경우 — 기록 모드 실측으로 교체 예정임을 파일 첫 키 `_note` 에 표시).
  - `parses_cmdline_with_quotes`: `"C:/Riot Games/.../LeagueClientUx.exe" "--app-port=51234" "--remoting-auth-token=abc_DEF-1"` → port 51234, password `abc_DEF-1`. 인자 없으면 None.
  - `parses_lockfile`: `LeagueClient:1234:51234:pw:https` → 51234/pw. 깨진 줄 → None.
  - `normalizes_mid_pick`: 블루 밴 3개 Some + 2 None, 레드 밴 3개, 레드 3번째 칸 `intent_id == Some(268)`(아지르)·`is_acting`, `acting_side == Red`, `acting_type == Pick`.
  - `normalizes_spectator_by_team_field`: `team` 값으로만 진영을 나눠 블루·레드 각 5명.
  - `delete_event_clears_session`: `eventType:"Delete"` → `ChampSelectSession(None)`.
  - `gameflow_transitions`: draft 가 있을 때 `GameStart` → `GAME_STARTING`, `Lobby` → `ENDED`.
  - `reconnect_rereads_credentials`: 호출마다 다른 값을 주는 가짜 `CredentialSource`(51234 → 없음 → 60001)로 `next_attempt` 세 번 → `Some(51234)`, `None`, `Some(60001)` (Review Focus 2).
- [ ] **Step 2: 실패 확인** — `cd apps/desktop && ../../scripts/dev-capped.sh cargo test -p nexus-lcu` → 컴파일 실패/FAIL.
- [ ] **Step 3: 구현** — 의존성은 `serde`, `serde_json` 만.
- [ ] **Step 4: PASS 확인** — 같은 명령, 전부 PASS. `cargo clippy -p nexus-lcu -- -D warnings`, `cargo fmt --check`.
- [ ] **Step 5: 커밋** — `git add apps/desktop/Cargo.toml apps/desktop/.gitignore apps/desktop/crates` / `git commit -m "feat(desktop): 롤 클라이언트 자격 정보·이벤트 해석과 밴픽 정규화 크레이트"`

### Task 6: 타우리 앱 — 창·트레이·이동 규칙·LCU 연결 루프

**Files:**

- Create: `apps/desktop/src-tauri/Cargo.toml`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `icons/*`(넥서스 로고에서 `tauri icon` 으로 생성)
- Create: `apps/desktop/src-tauri/src/main.rs`, `navigation.rs`, `tray.rs`, `lcu_client.rs`, `recorder.rs`
- Create: `apps/desktop/src-tauri/local/offline.html` (사이트 접속 실패 시 「다시 시도」 화면)

**Interfaces:**

- Consumes: Task 5 전부.
- Produces:
  - `navigation::classify_navigation(url: &Url, site: &Url) -> NavTarget` (`InApp` | `External`) — 같은 출처 → InApp; `discord.com` 의 `/oauth2/`·`/login`·`/api/oauth2/` 경로와 `hcaptcha.com` → InApp; 그 밖 http/https → External; 그 밖 스킴 → 차단(External 로 열지 않음).
  - `lcu_client::spawn(state_tx: tokio::sync::watch::Sender<LcuState>, recorder: Recorder)` — 2초 간격으로 `Reconnector::next_attempt` 에 윈도우용 `CredentialSource`(프로세스 cmdline(`sysinfo`) → 실패 시 `C:\Riot Games\League of Legends\lockfile`)를 넘겨 **매 시도마다 새로** 자격 정보를 읽고, rustls(LCU 연결 전용 인증서 검사 무시)로 `wss://127.0.0.1:{port}` + Basic `riot:{password}` 접속, `subscribe_messages()` 전송, 끊기면 `Searching` 으로.
  - `recorder::Recorder { enabled: AtomicBool }` — 켜져 있으면 원본 세션 JSON 을 `%APPDATA%/Nexus/recordings/{yyyyMMdd-HHmmss}.jsonl` 에 줄 단위 추가.
- 동작 값: 본창 라벨 `main`, 1280×800, 최소 1024×640, URL `NEXUS_SITE_URL`. 창 닫기 → 창 파괴 + 앱 유지(`RunEvent::ExitRequested` 에서 `prevent_exit`). 트레이 메뉴: 「넥서스 열기」「롤: 연결됨/대기 중」(비활성 표시줄)「밴픽 기록 남기기」(체크)「종료」. 두 번째 실행 → 창 열기. `nexus://open?path=/x` → `/x` 로 이동(경로는 `/` 로 시작하는 것만). 자동 시작은 첫 실행 때 켜 두고(기본 켜짐) 인자 `--hidden` 으로 등록 — 이 인자로 뜨면 창 없이 시작. 웹뷰 추가 인자 `--autoplay-policy=no-user-gesture-required`. 사이트 로드 실패 → `local/offline.html`.

- [ ] **Step 1: `navigation.rs` 실패 테스트** (`#[cfg(test)]`, Task 5 처럼 리눅스에서 돌 수 있게 이 모듈만 `nexus-lcu` 옆 순수 모듈로 두거나 `url` 크레이트만 쓰게 한다):
  - `https://labs-nexus.com/lol/rooms/1` → InApp; `https://discord.com/oauth2/authorize?..` → InApp; `https://discord.gg/abc` → External; `https://chzzk.naver.com/x` → External; `javascript:alert(1)` → 차단; `https://labs-nexus.com.evil.com/` → External.
- [ ] **Step 2: 구현** — 위 Interfaces 대로. `on_navigation` 과 새 창 요청(`on_new_window` / `window.open`) 모두 `classify_navigation` 을 거친다.
- [ ] **Step 3: 리눅스에서 순수 테스트 PASS** — `navigation` 테스트 실행.
- [ ] **Step 4: 커밋** — `git commit -m "feat(desktop): 넥서스 사이트 창·트레이 상주·이동 규칙·롤 클라이언트 연결"`
      (윈도우 빌드 확인은 Task 8 CI 에서)

### Task 7: 타우리 앱 — 다리·PC 열쇠 보관·열쇠 확인

**Files:**

- Create: `apps/desktop/src-tauri/src/bridge.rs`, `device_key.rs`, `apps/desktop/src-tauri/src/bridge-init.js`
- Modify: `main.rs`, `capabilities/default.json`

**Interfaces:**

- Consumes: Task 1 `GET /api/desktop/me`, Task 2 `NexusDesktopBridge` 형태(그대로 맞춘다), Task 6 `watch::Receiver<LcuState>`.
- Produces:
  - 타우리 명령 `desktop_version`, `desktop_status`, `desktop_pair(key)`, `desktop_unpair`, `desktop_open_external(url)`(http/https 만), `desktop_set_autostart(on)`, `desktop_get_autostart`; 상태 이벤트 `nexus://status`.
  - `bridge-init.js`: 초기화 스크립트로 주입. `location.origin === NEXUS_SITE_ORIGIN` 일 때만 `window.nexusDesktop` 정의(`__TAURI_INTERNALS__.invoke` 감싸기). `capabilities/default.json` 의 `remote.urls` 는 `https://labs-nexus.com/*` 하나.
  - `device_key::DeviceKeyStore` — `keyring` 서비스명 `"Nexus Desktop"`, 계정 `"device-key"`. `load() -> Option<String>`, `save(&str)`, `clear()`.
  - `device_key::handle_me_response(status: u16) -> KeyCheck` (`Valid` | `Revoked` | `Unknown`) — 401 → Revoked(보관함 비우고 `paired=false`), 2xx → Valid, 그 밖·네트워크 오류 → Unknown(열쇠 유지).
- 열쇠 확인 시점: 앱 시작, `pair` 직후, 이후 30분마다.

- [ ] **Step 1: `handle_me_response` 실패 테스트** — 401 → Revoked, 200 → Valid, 500·0(네트워크) → Unknown (Review Focus 5).
- [ ] **Step 2: 구현**
- [ ] **Step 3: 순수 테스트 PASS**, `cargo fmt --check`.
- [ ] **Step 4: 커밋** — `git commit -m "feat(desktop): 사이트와 앱 본체를 잇는 다리와 PC 열쇠 보관·확인"`

### Task 8: 자동 업데이트·윈도우 CI·Riot 신청서

**Files:**

- Modify: `apps/desktop/src-tauri/Cargo.toml`, `tauri.conf.json`, `main.rs` (updater)
- Create: `.github/workflows/desktop.yml`
- Modify: `docs/RIOT_PRODUCT_APPLICATION.md`, `docs/features/2026-12-07-nexus-desktop-design.md`(1단계 체크)

**Interfaces:**

- WebView2 없는 PC: `tauri.conf.json` `bundle.windows.webviewInstallMode` = `downloadBootstrapper`.
- 업데이트: `tauri-plugin-updater`, 엔드포인트 `https://github.com/mintscrew-bar/project_nexus/releases/latest/download/latest.json`, 공개키는 `tauri.conf.json`, 비밀키·암호는 GitHub Secret `TAURI_SIGNING_PRIVATE_KEY`·`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`(사용자가 등록 — `tauri signer generate` 결과를 넘겨줌). 시작 시·6시간마다 확인 → 받아 두고 트레이에 「다시 시작해 업데이트」.
- 워크플로:
  - `pull_request`/`push`(경로 `apps/desktop/**`): `ubuntu-latest` 에서 `cargo test -p nexus-lcu` + 순수 모듈 테스트, `windows-latest` 에서 `cargo build -p nexus-desktop --release`(설치 파일 없이 컴파일 확인).
  - `push` 태그 `desktop-v*`: `windows-latest` 에서 `tauri-apps/tauri-action` 으로 NSIS 설치 파일(`Nexus_x64-setup.exe`)·`latest.json` 을 Release 에 올림. 버전은 태그에서.
  - 메인 `ci.yml`·버전 범프와 분리(건드리지 않음).

- [ ] **Step 1: 업데이트 구현·워크플로 작성**
- [ ] **Step 2: 사용자에게 브랜치 푸시 허락 요청** → 허락되면 `git push -u origin feat/live-draft-overlay`, `gh api repos/mintscrew-bar/project_nexus/actions/runs` 로 desktop 워크플로 결과 확인. 윈도우 빌드 실패는 로그 보고 고쳐 다시 커밋(푸시는 허락 범위 안에서).
- [ ] **Step 3: Riot 신청서** — 데스크톱 앱 절 추가: 로컬 클라이언트 API 읽기 전용, 사설방 밴픽에서만 정보 표시, 랭크 밴픽 숨은 이름 비노출, 클라이언트 조작 없음.
- [ ] **Step 4: 커밋** — `git commit -m "feat(desktop): 자동 업데이트와 윈도우 빌드·배포 워크플로"`, 문서 커밋 별도 `docs: …`.
- [ ] **Step 5: 사용자 윈도우 PC 완료 확인 요청** — 스펙 7절 체크리스트(설치 → 디스코드 로그인 → 방 만들기·참가 → 경매 → 대진표 → 결과 보고, 창 닫고 트레이 메모리, 롤 켜고 끌 때 표시, `nexus://` 링크, 업데이트 한 번, 사진 올리기·링크 복사·알림 권한·배경음악, 관전석·참가석 밴픽 기록 한 판씩). 기록 파일을 받으면 Task 5 고정 데이터를 실측으로 교체하는 후속 커밋.
