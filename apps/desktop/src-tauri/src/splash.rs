//! 앱 시작 창(2026-12-11) — 앱을 직접 켜면 사이트 창보다 먼저 뜨는 작은 창.
//! 업데이트 확인·내려받기·설치 동안 무엇을 하는지 보여 준다(전에는 안내 없이 창이 사라졌다가 다시 켜졌다).
//! 화면은 앱에 든 `local/splash.html`. 이 창에는 앱 명령 권한이 없고, 본체가 eval 로 상태만 넘긴다.

use serde_json::json;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LABEL: &str = "splash";

/// 시작 창이 보여 줄 상태
pub enum SplashState<'a> {
    /// 업데이트 확인 중
    Checking,
    /// 새 버전을 받는 중 — 진행률(0~100)을 모르면 None
    Downloading { to: &'a str, pct: Option<u8> },
    /// 설치 중(곧 앱이 내려갔다 새 버전으로 열린다)
    Installing { to: &'a str },
}

/// 시작 창을 연다. 못 열면 None — 그래도 업데이트 확인과 본창 열기는 그대로 한다
pub fn open(app: &AppHandle) -> Option<WebviewWindow> {
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("splash.html".into()))
        .title("Nexus")
        .inner_size(360.0, 220.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .center()
        .focused(true)
        .build()
        .ok()
}

/// 상태를 넘긴다 — 페이지가 아직 안 떴으면 페이지가 뜰 때 마지막 상태(window.__splash)를 그린다
pub fn show(window: &WebviewWindow, state: SplashState<'_>) {
    let from = window.app_handle().package_info().version.to_string();
    let payload = match state {
        SplashState::Checking => json!({ "state": "checking" }),
        SplashState::Downloading { to, pct } => {
            json!({ "state": "downloading", "from": from, "to": to, "pct": pct })
        }
        SplashState::Installing { to } => json!({ "state": "installing", "from": from, "to": to }),
    };
    let _ = window.eval(format!(
        "window.__splash={payload};window.nexusSplash&&window.nexusSplash(window.__splash);"
    ));
}

/// 시작 창을 닫는다
pub fn close(window: Option<WebviewWindow>) {
    if let Some(window) = window {
        let _ = window.close();
    }
}
