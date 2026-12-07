# 데스크톱 앱 화면(앱 틀·홈·내전·로비) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 데스크톱 앱 안에서만 사이트가 앱 틀(제목 표시줄·왼쪽 메뉴·오른쪽 친구창)로 보이고, 새 홈·내전 카드·로비 배치·게임 종료 결과 자동 전환을 갖춘다. 브라우저 화면은 그대로.

**Architecture:** 앱이 사용자 에이전트에 `NexusDesktop/` 를 붙이고, 루트 레이아웃이 그걸 읽어 `DesktopModeProvider` 로 첫 HTML 부터 앱 틀을 그린다(번쩍임 없음). `AppShell` 은 앱 모드면 `DesktopShell` 을 쓴다. 창 조작은 다리 명령으로. 새 화면은 `/desktop`(홈)·`/desktop/result`(결과) 둘.

**Tech Stack:** Next.js 16 App Router, Tailwind, React Query, Zustand(friend/lobby store), Tauri 2, NestJS.

**Spec:** `docs/features/2026-12-07-desktop-app-shell-design.md` (시안 `docs/features/desktop-app-mockups/index.html`)

## Global Constraints

- 브라우저(앱 아님) 화면은 바뀌지 않는다 — 모든 변경은 앱 모드 분기 안.
- 앱 모드 판별: 사용자 에이전트에 `NexusDesktop/` 포함. 클라이언트에선 `useDesktopMode()`.
- 왼쪽 메뉴 순서·경로: 홈 `/desktop` · 내전 `/{slug}/tournaments` · 전적 `/{slug}/matches` · 상점 `/shop` · 방송 `/settings?tab=broadcast` · 설정 `/settings` (`slug` = 지금 게임, 기본 롤).
- 친구창 탭은 아이콘 세 개(친구·대화(안 읽은 수 배지)·클랜), 메시지 창은 친구창 왼쪽에 겹쳐 붙음.
- 꾸미기 자리: 아바타 테두리(왼쪽 메뉴 내 사진·친구창·메시지 창), 닉네임 폰트(친구창·메시지 창·홈 인사말·결과), 프로필 배경(홈 맨 위 배너), 카드 장식(로비 카드).
- 색은 사이트 다크 토큰(`bg-bg-primary` 등)·강조 `accent-primary`. 왼쪽 강조 막대 금지(CLAUDE.md).
- 웹 확인은 Playwright(`LD_LIBRARY_PATH=/home/haru/comfy-work/pwlibs/libs/usr/lib/x86_64-linux-gnu`, 개발 서버 3010, 앱 모드는 `userAgent` 에 ` NexusDesktop/0.1.1` 붙이고 가짜 다리 주입). API 테스트 명령은 기존과 같음.
- 커밋 전 lint(prettier·eslint), `apps/web/next-env.d.ts` 부수 변경 되돌림, 한글 주석, 작업 단위 커밋. 푸시는 이 브랜치에만.

## Review Focus

1. **앱이 켜질 때 사이트 머리글이 번쩍** — 첫 HTML 에 사이트 머리글이 없어야 한다. → Task 2 `curl 첫 HTML 에 앱 틀만`.
2. **브라우저 사용자 화면 변화** — 앱 모드가 아니면 머리글·바닥글·방 카드·로비가 전과 같아야 한다. → Task 3·5·6 의 「브라우저 그대로」 확인.
3. **창 닫기 = 앱 종료로 오해** — 제목 표시줄 ✕ 는 트레이로 숨긴다(기존 창 닫기와 같음). → Task 1 `desktop_window_close` 가 창을 숨김.
4. **게임 종료 자동 전환이 입력 중인 화면을 빼앗음** — 입력칸에 포커스가 있거나 모달이 열려 있으면 넘기지 않고 알림만. → Task 7 `입력 중이면 전환 대신 알림`.
5. **친구창 접힘 상태 기억** — 접어 두면 다음 화면·다음 실행에도 접혀 있어야. → Task 3 `친구창 접힘 기억`.

---

### Task 1: 앱 본체 — 기본 제목 표시줄 끄기·창 조작 명령·앱 표시 UA

**Files:** Modify `apps/desktop/src-tauri/src/{window.rs,bridge.rs,bridge-init.js,main.rs}`, `apps/web/src/lib/desktop.ts`

**Interfaces:**

- Produces: 다리 메서드 `windowMinimize(): Promise<void>`, `windowToggleMaximize(): Promise<boolean /*최대화 여부*/>`, `windowClose(): Promise<void>`(창 숨김 → 트레이), `windowStartDrag(): Promise<void>`. 타우리 명령 `desktop_window_minimize`·`desktop_window_toggle_maximize`·`desktop_window_close`·`desktop_window_start_drag`(부른 창 기준, `from_site` 확인).
- 사이트 창 빌더: `.decorations(false)`, `.user_agent(<WebView2 기본 UA> + " NexusDesktop/" + 앱 버전)` — 기본 UA 는 빌더가 정하지 않으면 `additional_browser_args` 대신 `user_agent` 로 전체를 지정해야 하므로, 빌더가 런타임 기본 UA 를 얻는 방법을 확인(못 얻으면 Edge WebView2 표준 UA 문자열 + 접미사).

- [ ] Step 1: `check-bridge-js.cjs` 에 새 메서드 4개·명령 이름 검사 추가 → 실패 확인 → bridge-init.js 수정 → 통과.
- [ ] Step 2: Rust 명령·빌더 수정, `cargo fmt`, 순수 테스트 재실행. `NexusDesktopBridge` 타입에 메서드 추가.
- [ ] Step 3: 커밋 `feat(desktop): 기본 제목 표시줄을 끄고 사이트가 창을 조작하는 다리 명령`.

### Task 2: 사이트 — 앱 모드 판별(서버부터)

**Files:** Create `apps/web/src/lib/desktop-mode.ts`, `apps/web/src/components/desktop-shell/DesktopModeProvider.tsx`; Modify `apps/web/src/app/layout.tsx`

**Interfaces:**

- Produces: `isDesktopUserAgent(ua: string | null): boolean` (`/NexusDesktop\//`), `DesktopModeProvider({ desktop, children })`, `useDesktopMode(): boolean`.
- 루트 레이아웃이 `headers()` 의 `user-agent` 로 판별해 `<DesktopModeProvider desktop>` 로 감싸고, 앱 모드면 `<html className="... nexus-desktop">`.

- [ ] Step 1: node 확인 스크립트로 `isDesktopUserAgent` (앱 UA → true, 크롬·엣지 UA → false, null → false) 실패 확인 → 구현 → 통과.
- [ ] Step 2: 레이아웃 연결. `curl -A "<엣지 UA> NexusDesktop/0.1.1" localhost:3010/community` 의 HTML 에 `nexus-desktop` 있음, 일반 UA 엔 없음 확인(Task 3 전이라 틀은 아직 사이트).
- [ ] Step 3: 커밋 `feat(web): 데스크톱 앱 요청을 서버에서 알아보는 앱 모드`.

### Task 3: 앱 틀 — 제목 표시줄·왼쪽 메뉴·오른쪽 친구창

**Files:** Create `apps/web/src/components/desktop-shell/{DesktopShell.tsx,DesktopTitleBar.tsx,DesktopNav.tsx,DesktopSocialPanel.tsx,lcu-status-label.ts}`; Modify `components/layout/AppShell.tsx`, `components/domain/FloatingDmPanel.tsx`(앱 모드 위치), `stores/friend-store.ts`(접힘 상태 저장이 없으면 추가)

**Interfaces:**

- Consumes: Task 1 다리 메서드, Task 2 `useDesktopMode`, `useDesktopBridge().status`, 기존 `FriendsPanel` 내용·`FloatingDmPanel`·`UserAvatarDecoration`·`UserName`.
- Produces: `lcuStatusLabel(status: DesktopStatus | null): { tone: "ok" | "wait" | "live"; text: string }` — `null`/`searching` → wait "롤 대기 중", `connected`+`Lobby` → ok "롤 연결됨 · 로비", `ChampSelect` → live "밴픽 중", `InProgress`/`GameStart` → live "게임 중", `EndOfGame`/`PreEndOfGame` → ok "게임 종료", 그 밖 connected → ok "롤 연결됨".
- `AppShell`: `useDesktopMode()` 면 `<DesktopShell>{children}</DesktopShell>` 만(사이트 Header·Footer·CreatorPromoStrip·ActiveRoomBanner 없음). 방송 오버레이 경로는 기존대로 셸 없음.
- 본문: 둥근 왼쪽 위 모서리 패널(`rounded-tl-2xl bg-bg-secondary`), 스크롤은 본문 안.
- 친구창: 너비 280px, 열고 닫기(제목 표시줄 버튼), 접힘 `localStorage["nexus.desktop.socialOpen"]`.

- [ ] Step 1: `lcuStatusLabel` node 확인 스크립트(위 6가지) 실패 → 구현 → 통과.
- [ ] Step 2: Playwright(앱 UA + 가짜 다리, 로그인 흉내): 제목 표시줄·메뉴 6개(이름·경로)·친구창·사이트 머리글 없음, 메뉴 「내전」 누르면 `/lol/tournaments` 이고 활성 표시, 창 버튼이 다리 메서드 호출, 친구창 접고 새로고침해도 접혀 있음, 일반 UA 는 사이트 머리글 그대로 — 실패 확인 → 구현 → 통과. 1280×800 스크린샷.
- [ ] Step 3: lint·커밋 `feat(web): 데스크톱 앱 틀 — 제목 표시줄·왼쪽 메뉴·친구창`.

### Task 4: 홈 `/desktop`

**Files:** Create `apps/web/src/app/desktop/page.tsx`, `components/desktop-shell/home/{HomeBanner.tsx,ActiveRoomCard.tsx,LiveStreamers.tsx,RecruitingRooms.tsx}`

**Interfaces:**

- Consumes: `useLobbyStore` 활성 방, `streamerApi.list("LOL")`(방송 중만, 최대 3, 시참 내전 방 있으면 「시참 내전 참가」 → 그 방, 없으면 「방송 보기」 → 방송 주소 외부 열기), `roomApi.getRooms({ status: "WAITING" })` 최대 3줄(줄 클릭 = 방 들어가기, 기존 `handleRoomClick` 과 같은 경로), 내 꾸미기 로드아웃(`useCosmeticLoadouts`)·`LiveBanner`·`UserName`.
- 앱 모드가 아니면 `redirect("/")`(서버에서 UA 판별).

- [ ] Step 1: Playwright(API 가짜): 배너 인사말에 닉네임, 참가 중 방 카드(있을 때만), 스트리머 카드(방송 중만), 모집 중 줄 클릭 시 방 주소로 이동, 일반 UA 로 `/desktop` → `/` — 실패 → 구현 → 통과, 스크린샷.
- [ ] Step 2: lint·커밋 `feat(web): 데스크톱 앱 홈 — 참가 중인 방·방송 중 스트리머·모집 중 내전`.

### Task 5: 내전 탭 앱 카드

**Files:** Create `components/desktop-shell/DesktopRoomCard.tsx`; Modify `components/rooms/RoomList.tsx`(앱 모드면 두 줄 격자 + `DesktopRoomCard`, 검색·상태 탭 위치는 기존)

**Interfaces:** `DesktopRoomCard({ room, currentUserId, onClick })` — 기존 `RoomCard` 와 같은 `onClick`. 배지(참가 중·스트리머 모드·방송 중·비공개·Discord·팀 구성), 방장, 인원 막대, 상태 글, 꽉 찼고 내 방 아니면 「관전으로 들어가요」, 마우스 올리면 「들어가기 →」, 참가 중이면 맨 앞·강조 바탕. 버튼 없음.

- [ ] Step 1: Playwright(가짜 방 목록): 앱 모드 카드에 버튼 없음·카드 클릭 시 `handleRoomClick` 경로로 이동·참가 중 방이 첫 카드·꽉 찬 방 문구, 일반 UA 는 기존 카드 — 실패 → 구현 → 통과.
- [ ] Step 2: 커밋 `feat(web): 데스크톱 앱 내전 탭 — 눌러서 들어가는 방 카드`.

### Task 6: 로비 앱 배치

**Files:** Modify `app/[game]/tournaments/[id]/lobby/page.tsx`(앱 모드 분기 한 곳), Create `components/desktop-shell/DesktopLobbyLayout.tsx`

**Interfaces:** `DesktopLobbyLayout({ header, participants, chat, actions, lcuHint })` — 시안 e 배치(왼쪽: 머리·설정 칩·참가자 5×2 세로 카드·안내 줄·버튼 줄 / 오른쪽 300px 채팅). 로비 페이지는 기존 조각(참가자 목록·채팅·버튼)을 이 배치에 넣기만 한다. 참가자 카드는 기존 `PortraitParticipantCard`(카드 장식·아바타 테두리 그대로).

- [ ] Step 1: `/dev/lobby-layout` 미리보기를 앱 UA 로 열어 배치(5열 카드·오른쪽 채팅·안내 줄) 확인 스크립트 실패 → 구현 → 통과, 일반 UA 는 기존 배치, 1280×800 스크린샷.
- [ ] Step 2: 커밋 `feat(web): 데스크톱 앱 로비 배치`.

### Task 7: 게임 종료 결과 화면·자동 전환

**Files:** API Create `apps/api/src/modules/desktop/desktop-result.service.ts`(+spec), Modify `desktop.controller.ts`(`GET /desktop/last-result`, JwtAuthGuard); Web Create `app/desktop/result/page.tsx`, `components/desktop-shell/useDesktopAutoRoute.ts`

**Interfaces:**

- `DesktopResultService.lastResult(userId, now = Date.now()): Promise<{ matchId; roomName; completedAt; result } | null>` — 30분 안에 끝났거나 진행 중인 내 경기(방장·팀원·로스터) 중 가장 최근, `result` 는 `dataCollected` 면 Riot 요약(`BroadcastService` 의 `riotResult` 와 같은 모양) 아니면 `provisionalResult`, 둘 다 없으면 null.
- `shouldAutoRoute(phase: string | null, prevPhase: string | null, busy: boolean): "route" | "notify" | "none"` — `prevPhase` 가 InProgress/GameStart 였고 `phase` 가 EndOfGame/PreEndOfGame 이면 busy ? notify : route.
- `busy` = 포커스가 입력칸(input·textarea·contenteditable)이거나 열린 dialog 있음.

- [ ] Step 1: API spec(결과 없음 → null, 임시 결과 → result, 30분 지난 경기 제외) 실패 → 구현 → 통과. `shouldAutoRoute` node 확인(게임 중→종료·busy 아님 route, busy notify, 로비→종료 none) 실패 → 구현 → 통과.
- [ ] Step 2: 결과 화면(시안 d: 승리 팀·킬 스코어·MVP 카드·양 팀 스코어보드·내 줄 강조·「롤 결과창 기준 임시 기록」 문구는 임시일 때만), Playwright(가짜 API) 확인, 스크린샷.
- [ ] Step 3: 커밋 `feat: 데스크톱 앱 게임 종료 결과 화면과 자동 전환`.

### Task 8: 마무리 — 앱 빌드·문서

- [ ] Step 1: 브랜치 푸시 → 데스크톱 워크플로(윈도우 컴파일) 통과 확인.
- [ ] Step 2: 설계 문서 끝에 「구현 메모」(UA 판별 위치, 친구창 저장 키) 추가, 커밋 `docs: 데스크톱 앱 화면 구현 메모`.
