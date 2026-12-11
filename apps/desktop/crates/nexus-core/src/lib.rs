//! 넥서스 데스크톱 앱 순수 로직 — 이동 규칙, nexus:// 링크, 열쇠 확인 응답 해석, 롤 설치 폴더 찾기.
//! 타우리에 기대지 않아 리눅스에서도 테스트한다(docs/superpowers/plans/2026-12-07-nexus-desktop-stage1.md).

pub mod diag;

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
    /// 앱을 켠 직후 — 창을 열고 켰든 윈도우 자동 시작이든(2026-12-11부터 둘 다 바로 설치)
    Startup,
    /// 켜 둔 채 6시간마다 확인 — 쓰는 도중이라 받아 두기만 한다
    Periodic,
}

/// 받아 둔 업데이트를 지금 설치할지 — 밴픽·게임 중에는 앱을 내리지 않는다
pub fn should_install_update_now(trigger: UpdateTrigger, gameflow_phase: Option<&str>) -> bool {
    match trigger {
        UpdateTrigger::Quit => true,
        // 제목 줄 「다시 시작」과 같은 기준(결과 집계 대기 포함)
        UpdateTrigger::Startup => can_restart_for_update(gameflow_phase),
        UpdateTrigger::Periodic => false,
    }
}

/// 업데이트 내려받기 진행률(0~100) — 시작 창 진행 막대. 전체 크기를 모르면 None(「받는 중」만 보인다)
pub fn download_percent(received: u64, total: Option<u64>) -> Option<u8> {
    let total = total.filter(|t| *t > 0)?;
    Some((received.min(total) * 100 / total) as u8)
}

/// 프로세스 스냅숏 (번호, 부모 번호, 실행 파일 이름) 에서 이름이 같은 것들의 번호 — 대소문자 무시.
/// 롤 클라이언트 찾기가 2초마다 모든 프로세스를 열어 명령줄을 읽던 것을(2026-12-11 전),
/// 이름만 먼저 보고 클라이언트가 있을 때 그 하나만 열도록 바꾸는 데 쓴다.
pub fn pids_named(procs: &[(u32, u32, String)], name: &str) -> Vec<u32> {
    procs
        .iter()
        .filter(|(_, _, n)| n.eq_ignore_ascii_case(name))
        .map(|(pid, _, _)| *pid)
        .collect()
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

/// 앱 창 크기 — 하나로 고정(2026-12-09 사용자 결정: 「앱창 크기 그냥 하나로 하자」).
/// 사이트는 늘 1600×900(논리 픽셀) 기준으로 그린다.
pub const WINDOW_BASE_WIDTH: f64 = 1600.0;
pub const WINDOW_BASE_HEIGHT: f64 = 900.0;

/// 실제로 쓸 창 크기와 웹뷰 확대 배율
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WindowFit {
    pub width: f64,
    pub height: f64,
    /// 창 폭 ÷ 1600 — 사이트가 보는 화면 폭이 늘 1600 이 되게
    pub zoom: f64,
}

/// 화면 작업 영역(작업 표시줄 뺀 곳, 논리 픽셀)에 맞춘 창 — 들어가면 1600×900,
/// 안 들어가면 들어가는 가장 큰 16:9 로 줄이고 내용도 같은 비율로 줄인다
pub fn fit_window(work_width: f64, work_height: f64) -> WindowFit {
    let scale = (work_width / WINDOW_BASE_WIDTH)
        .min(work_height / WINDOW_BASE_HEIGHT)
        .min(1.0);
    // 아주 작은 화면이어도 글자가 읽히는 선(0.6배)까지만
    let scale = if scale.is_finite() {
        scale.max(0.6)
    } else {
        1.0
    };
    let width = (WINDOW_BASE_WIDTH * scale).floor();
    WindowFit {
        width,
        height: (WINDOW_BASE_HEIGHT * scale).floor(),
        zoom: width / WINDOW_BASE_WIDTH,
    }
}
