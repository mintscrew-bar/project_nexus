//! 넥서스 데스크톱 앱 순수 로직 — 이동 규칙, nexus:// 링크, 열쇠 확인 응답 해석, 롤 설치 폴더 찾기.
//! 타우리에 기대지 않아 리눅스에서도 테스트한다(docs/superpowers/plans/2026-12-07-nexus-desktop-stage1.md).

use url::Url;

/// 앱 창에서 어떤 주소로 가려 할 때 어떻게 할지
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NavTarget {
    /// 앱 창 안에서 연다
    InApp,
    /// 기본 브라우저로 연다
    External,
    /// 열지 않는다(javascript:, file: 등)
    Blocked,
}

/// 앱 안에 남겨야 하는 바깥 로그인·계정 연결 흐름 (호스트, 경로 접두사들). 빈 목록이면 호스트 전체.
/// 사이트에서 하던 로그인·연결이 앱에서도 끝까지 이어져야 한다(브라우저로 넘기면 결과가 앱에 안 돌아온다).
const AUTH_FLOWS: &[(&str, &[&str])] = &[
    // 디스코드 로그인·계정 연결·봇 추가
    ("discord.com", &["/oauth2/", "/api/oauth2/", "/login"]),
    // 치지직 계정 연결 — 치지직 인증 화면과 네이버 로그인
    ("chzzk.naver.com", &["/account-interlock"]),
    ("nid.naver.com", &[]),
    // 구글 로그인
    ("accounts.google.com", &[]),
];

/// 넥서스 사이트와 디스코드 로그인 흐름은 앱 안, 그 밖의 웹 주소는 브라우저, 이상한 스킴은 막는다.
pub fn classify_navigation(url: &Url, site: &Url) -> NavTarget {
    match url.scheme() {
        "http" | "https" => {}
        _ => return NavTarget::Blocked,
    }
    if url.origin() == site.origin() {
        return NavTarget::InApp;
    }
    let host = url.host_str().unwrap_or_default();
    if url.scheme() == "https" {
        let in_auth_flow = AUTH_FLOWS.iter().any(|(flow_host, paths)| {
            host == *flow_host
                && (paths.is_empty() || paths.iter().any(|p| url.path().starts_with(p)))
        });
        if in_auth_flow {
            return NavTarget::InApp;
        }
        // 디스코드 로그인 중 뜨는 보안 문자
        if host == "hcaptcha.com" || host.ends_with(".hcaptcha.com") {
            return NavTarget::InApp;
        }
    }
    NavTarget::External
}

/// 새 창 요청(target=_blank·window.open)을 어떻게 할지
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PopupAction {
    /// 지금 화면을 덮지 않고 같은 규칙을 가진 앱 창을 하나 더 연다(방송 조작 패널 등)
    OpenAppWindow,
    /// 기본 브라우저로
    External,
    /// 열지 않는다
    Deny,
}

/// 새 창 요청 — 앱 안 주소면 앱 창을 하나 더, 바깥은 브라우저, 이상한 주소는 막는다
pub fn popup_action(url: &Url, site: &Url) -> PopupAction {
    match classify_navigation(url, site) {
        NavTarget::InApp => PopupAction::OpenAppWindow,
        NavTarget::External => PopupAction::External,
        NavTarget::Blocked => PopupAction::Deny,
    }
}

/// `nexus://open?path=/lol/rooms/abc` → `/lol/rooms/abc`. 사이트 안 경로만 받는다.
pub fn deep_link_path(url: &Url) -> Option<String> {
    if url.scheme() != "nexus" || url.host_str() != Some("open") {
        return None;
    }
    let path = url
        .query_pairs()
        .find(|(k, _)| k == "path")
        .map(|(_, v)| v.into_owned())?;
    // 제어 문자(탭·줄바꿈 — 주소 해석에서 지워진다)·역슬래시는 받지 않는다
    if path.chars().any(|c| c.is_control() || c == '\\') {
        return None;
    }
    // 문자열 모양이 아니라 실제로 이어 붙인 결과가 같은 출처인지로 판정한다
    let probe = Url::parse("https://nexus.invalid").ok()?;
    join_site_path(&probe, &path)?;
    Some(path)
}

/// 사이트 안 경로를 이어 붙인다. 결과가 사이트 출처를 벗어나면(`//evil.com` 등) None.
pub fn join_site_path(site: &Url, path: &str) -> Option<Url> {
    if !path.starts_with('/') || path.chars().any(|c| c.is_control() || c == '\\') {
        return None;
    }
    let joined = site.join(path).ok()?;
    (joined.origin() == site.origin()).then_some(joined)
}

/// `GET /api/desktop/me` 결과
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyCheck {
    Valid,
    /// 끊긴 열쇠 — 보관함을 비우고 짝 없음으로
    Revoked,
    /// 서버 오류·네트워크 끊김 — 열쇠는 그대로 둔다
    Unknown,
}

/// 상태 코드 → 열쇠 판정. 0 은 네트워크 오류(응답 없음)
pub fn handle_me_response(status: u16) -> KeyCheck {
    match status {
        200..=299 => KeyCheck::Valid,
        401 => KeyCheck::Revoked,
        _ => KeyCheck::Unknown,
    }
}

/// 업데이트를 받아 둔 뒤 어느 때인지
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpdateTrigger {
    /// 트레이 「종료」
    Quit,
    /// 윈도우 자동 시작으로 창 없이 켜진 직후
    HiddenStartup,
    /// 쓰는 중(창을 열고 켰거나 주기 확인)
    Periodic,
}

/// 받아 둔 업데이트를 지금 설치할지 — 밴픽·게임 중에는 앱을 내리지 않는다
pub fn should_install_update_now(trigger: UpdateTrigger, gameflow_phase: Option<&str>) -> bool {
    match trigger {
        UpdateTrigger::Quit => true,
        UpdateTrigger::HiddenStartup => !matches!(
            gameflow_phase,
            Some("ChampSelect" | "GameStart" | "InProgress" | "Reconnect")
        ),
        UpdateTrigger::Periodic => false,
    }
}

/// `GET /api/desktop/me` 응답에서 열쇠 주인 계정 id
pub fn me_user_id(body: &str) -> Option<String> {
    serde_json::from_str::<serde_json::Value>(body)
        .ok()?
        .get("userId")?
        .as_str()
        .map(str::to_string)
}

/// `C:\ProgramData\Riot Games\RiotClientInstalls.json` 에서 롤 설치 폴더들(lockfile 위치 후보)
pub fn league_dirs_from_riot_installs(json: &str) -> Vec<String> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(json) else {
        return Vec::new();
    };
    value
        .get("associated_client")
        .and_then(serde_json::Value::as_object)
        .map(|clients| {
            clients
                .keys()
                .filter(|dir| dir.to_ascii_lowercase().contains("league of legends"))
                .cloned()
                .collect()
        })
        .unwrap_or_default()
}

/// 기록 모드에서 롤 게임 클라이언트 실시간 데이터(127.0.0.1:2999)를 저장할지 —
/// 기록 모드가 켜져 있고 게임 화면(플레이·관전 중, 결과 직전)일 때만.
pub fn should_record_live_client(recording: bool, gameflow_phase: Option<&str>) -> bool {
    recording && matches!(gameflow_phase, Some("InProgress" | "WaitingForStats"))
}

/// 제목 표시줄 「새 버전 준비됨 · 다시 시작」 — 밴픽·게임 중(결과 집계 대기 포함)에는 앱을 내리지 않는다.
/// 롤이 꺼져 있으면(단계 없음) 언제든 된다.
pub fn can_restart_for_update(gameflow_phase: Option<&str>) -> bool {
    !matches!(
        gameflow_phase,
        Some("ChampSelect" | "GameStart" | "InProgress" | "Reconnect" | "WaitingForStats")
    )
}

/// 친구창에 보이는 내 롤 활동 — 앱이 서버로 보낸다(「밴픽 중」「게임 중 · 사설방」)
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LolActivityKind {
    ChampSelect,
    InGame,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct LolActivity {
    pub kind: LolActivityKind,
    /// 사설방(사용자 설정 게임)인지
    pub custom: bool,
}

/// 롤 게임 흐름 단계 → 친구창 활동. 로비·대기열·결과창·롤 꺼짐은 활동 없음(온라인/방 상태로 보인다).
pub fn lol_activity(gameflow_phase: Option<&str>, is_custom: bool) -> Option<LolActivity> {
    let kind = match gameflow_phase? {
        "ChampSelect" => LolActivityKind::ChampSelect,
        "GameStart" | "InProgress" | "Reconnect" => LolActivityKind::InGame,
        _ => return None,
    };
    Some(LolActivity {
        kind,
        custom: is_custom,
    })
}

/// 친구창 롤 활동을 지금 보낼지 — 활동이 바뀌었으면 바로, 같은 활동이 이어지면 `heartbeat` 마다.
/// 활동 없음이 이어지면 보내지 않는다(서버는 3분 넘게 소식이 없으면 활동을 지운다).
pub fn presence_due(
    now: &Option<LolActivity>,
    last_sent: &Option<LolActivity>,
    since_sent: std::time::Duration,
    heartbeat: std::time::Duration,
) -> bool {
    if now != last_sent {
        return true;
    }
    now.is_some() && since_sent >= heartbeat
}

/// 앱 창 크기 — 롤 클라이언트처럼 16:9 세 가지 중에서 고른다(사용자 결정 2026-12-08).
/// 사이트는 언제나 1280×720(논리 픽셀) 기준으로 그리고, 창이 통째로 확대·축소한다.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowSize {
    Small,
    Medium,
    Large,
}

/// 사이트가 그리는 기준 폭 — 이 폭에서 배율 1
pub const WINDOW_BASE_WIDTH: f64 = 1280.0;

impl WindowSize {
    pub const ALL: [WindowSize; 3] = [WindowSize::Small, WindowSize::Medium, WindowSize::Large];
    /// 처음 켤 때(들어가면)
    pub const DEFAULT: WindowSize = WindowSize::Medium;

    /// 창 안쪽 크기(논리 픽셀 — 윈도우 배율을 곱하기 전)
    pub fn logical(self) -> (f64, f64) {
        match self {
            WindowSize::Small => (1024.0, 576.0),
            WindowSize::Medium => (1280.0, 720.0),
            WindowSize::Large => (1600.0, 900.0),
        }
    }

    /// 웹뷰 확대 배율 — 사이트가 보는 화면 폭이 늘 1280 이 되게
    pub fn zoom(self) -> f64 {
        self.logical().0 / WINDOW_BASE_WIDTH
    }

    /// 저장·다리용 이름 ("1280x720")
    pub fn id(self) -> &'static str {
        match self {
            WindowSize::Small => "1024x576",
            WindowSize::Medium => "1280x720",
            WindowSize::Large => "1600x900",
        }
    }

    pub fn parse(raw: &str) -> Option<WindowSize> {
        let raw = raw.trim();
        WindowSize::ALL.into_iter().find(|size| size.id() == raw)
    }

    /// 화면 작업 영역(작업 표시줄 뺀 곳, 논리 픽셀)에 창이 다 들어가는지
    pub fn fits(self, work_width: f64, work_height: f64) -> bool {
        let (w, h) = self.logical();
        w <= work_width && h <= work_height
    }
}

/// 켤 때 쓸 창 크기 — 저장한 크기가 화면에 들어가면 그것, 아니면 들어가는 것 중 가장 큰 것(기본보다 크진 않게),
/// 아무것도 안 들어가면 가장 작은 것
pub fn choose_window_size(
    saved: Option<WindowSize>,
    work_width: f64,
    work_height: f64,
) -> WindowSize {
    if let Some(size) = saved {
        if size.fits(work_width, work_height) {
            return size;
        }
    }
    let ceiling = saved.unwrap_or(WindowSize::DEFAULT);
    WindowSize::ALL
        .into_iter()
        .rev()
        .filter(|size| size.logical().0 <= ceiling.logical().0)
        .find(|size| size.fits(work_width, work_height))
        .unwrap_or(WindowSize::Small)
}
