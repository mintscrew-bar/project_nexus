//! 사이트 ↔ 본체 다리 명령. 넥서스 출처 창에서만 받는다(권한 설정 + 여기서 한 번 더 확인).

use crate::{device_key, window, AppState};
use nexus_lcu::LcuConnection;
use serde::Serialize;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

/// 페이지에 넣을 다리 스크립트 — 사이트 출처를 박아 넣는다
pub fn init_script() -> String {
    include_str!("bridge-init.js").replace(
        "__NEXUS_SITE_ORIGIN__",
        &window::site_url().origin().ascii_serialization(),
    )
}

/// 부른 창이 넥서스 사이트를 띄우고 있는지
fn from_site(webview: &WebviewWindow) -> Result<(), String> {
    let url = webview.url().map_err(|e| e.to_string())?;
    if url.origin() == window::site_url().origin() {
        Ok(())
    } else {
        Err("넥서스 사이트에서만 쓸 수 있습니다".into())
    }
}

#[derive(Serialize)]
pub struct DesktopStatus {
    paired: bool,
    lcu: LcuConnection,
    phase: Option<String>,
}

#[tauri::command]
pub fn desktop_version(app: AppHandle, webview: WebviewWindow) -> Result<String, String> {
    from_site(&webview)?;
    Ok(app.package_info().version.to_string())
}

#[tauri::command]
pub fn desktop_status(app: AppHandle, webview: WebviewWindow) -> Result<DesktopStatus, String> {
    from_site(&webview)?;
    let state = app.state::<AppState>();
    let lcu = state.lcu.borrow();
    Ok(DesktopStatus {
        paired: state.paired.load(Ordering::SeqCst),
        lcu: lcu.connection,
        phase: lcu.phase.clone(),
    })
}

#[tauri::command]
pub async fn desktop_pair(
    app: AppHandle,
    webview: WebviewWindow,
    key: String,
) -> Result<(), String> {
    from_site(&webview)?;
    if !key.starts_with("nxd_") || key.len() > 128 {
        return Err("올바른 PC 열쇠가 아닙니다".into());
    }
    if !device_key::save(&key) {
        return Err("PC 열쇠를 저장하지 못했습니다".into());
    }
    app.state::<AppState>().paired.store(true, Ordering::SeqCst);
    device_key::check(&app).await;
    Ok(())
}

#[tauri::command]
pub fn desktop_unpair(app: AppHandle, webview: WebviewWindow) -> Result<(), String> {
    from_site(&webview)?;
    device_key::clear();
    app.state::<AppState>()
        .paired
        .store(false, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn desktop_open_external(
    app: AppHandle,
    webview: WebviewWindow,
    url: String,
) -> Result<(), String> {
    from_site(&webview)?;
    let parsed = url::Url::parse(&url).map_err(|e| e.to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("웹 주소만 열 수 있습니다".into());
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn desktop_set_autostart(
    app: AppHandle,
    webview: WebviewWindow,
    on: bool,
) -> Result<(), String> {
    from_site(&webview)?;
    let launcher = app.autolaunch();
    if on {
        launcher.enable()
    } else {
        launcher.disable()
    }
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn desktop_get_autostart(app: AppHandle, webview: WebviewWindow) -> Result<bool, String> {
    from_site(&webview)?;
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}
