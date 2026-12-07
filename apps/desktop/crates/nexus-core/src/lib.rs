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

/// 디스코드에서 앱 안에 남겨야 하는 로그인·계정 연결 경로
const DISCORD_AUTH_PATHS: &[&str] = &["/oauth2/", "/api/oauth2/", "/login"];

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
        if host == "discord.com" && DISCORD_AUTH_PATHS.iter().any(|p| url.path().starts_with(p)) {
            return NavTarget::InApp;
        }
        // 디스코드 로그인 중 뜨는 보안 문자
        if host == "hcaptcha.com" || host.ends_with(".hcaptcha.com") {
            return NavTarget::InApp;
        }
    }
    NavTarget::External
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
    // `//evil.com` 같은 다른 사이트 주소를 막는다
    if !path.starts_with('/') || path.starts_with("//") || path.starts_with("/\\") {
        return None;
    }
    Some(path)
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
