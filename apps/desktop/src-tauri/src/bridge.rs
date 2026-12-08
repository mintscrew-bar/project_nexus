//! 사이트 ↔ 본체 다리 명령. 넥서스 출처 창에서만 받는다(권한 설정 + 여기서 한 번 더 확인).

use crate::{device_key, window, AppState};
use nexus_lcu::LcuConnection;
use serde::Serialize;
use std::sync::atomic::Ordering;
use tauri::ipc::Request;
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

/// 페이지에 넣을 다리 스크립트 — 사이트 출처와 본창 여부(앱 틀을 그릴지)를 박아 넣는다
pub fn init_script(frame: bool) -> String {
    include_str!("bridge-init.js")
        .replace(
            "__NEXUS_SITE_ORIGIN__",
            &window::site_url().origin().ascii_serialization(),
        )
        .replace("__NEXUS_FRAME__", if frame { "true" } else { "false" })
}

/// 부른 쪽이 넥서스 사이트인지.
/// 요청의 Origin 헤더(부른 프레임의 출처)가 있으면 그것으로 판정한다 — 넥서스 화면 안에 다른 사이트
/// iframe 이 있어도 그 iframe 은 통과하지 못한다. 헤더가 없을 때(IPC 대체 경로)만 창 주소로 판정한다.
fn from_site(webview: &WebviewWindow, request: &Request<'_>) -> Result<(), String> {
    let site = window::site_url().origin().ascii_serialization();
    let denied = || Err("넥서스 사이트에서만 쓸 수 있습니다".to_string());
    if let Some(origin) = request.headers().get("origin") {
        return if origin.to_str().ok() == Some(site.as_str()) {
            Ok(())
        } else {
            denied()
        };
    }
    let url = webview.url().map_err(|e| e.to_string())?;
    if url.origin().ascii_serialization() == site {
        Ok(())
    } else {
        denied()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStatus {
    paired: bool,
    /// 열쇠 주인 계정 id(서버 확인값) — 사이트가 지금 계정과 비교한다
    paired_user_id: Option<String>,
    lcu: LcuConnection,
    phase: Option<String>,
    /// 마지막 사설방 결과창의 게임 번호 — 사이트가 바뀜을 보고 결과 화면으로 넘긴다
    last_eog_game_id: Option<i64>,
    /// 받아 둔 새 버전(없으면 None) — 제목 표시줄 「새 버전 준비됨 · 다시 시작」
    pending_update: Option<String>,
}

#[tauri::command]
pub fn desktop_version(
    app: AppHandle,
    webview: WebviewWindow,
    request: Request<'_>,
) -> Result<String, String> {
    from_site(&webview, &request)?;
    Ok(app.package_info().version.to_string())
}

#[tauri::command]
pub fn desktop_status(
    app: AppHandle,
    webview: WebviewWindow,
    request: Request<'_>,
) -> Result<DesktopStatus, String> {
    from_site(&webview, &request)?;
    let state = app.state::<AppState>();
    // 잠금·빌림은 값을 꺼낸 뒤 바로 놓는다(반환식 안 임시값이 state 보다 오래 살지 않게)
    let paired_user_id = state.paired_user.lock().unwrap().clone();
    let pending_update = state
        .pending_update
        .lock()
        .unwrap()
        .as_ref()
        .map(|p| p.update.version.clone());
    let (lcu, phase, last_eog_game_id) = {
        let lcu = state.lcu.borrow();
        (
            lcu.connection,
            lcu.phase.clone(),
            lcu.eog.as_ref().map(|e| e.game_id),
        )
    };
    Ok(DesktopStatus {
        paired: state.paired.load(Ordering::SeqCst),
        paired_user_id,
        lcu,
        phase,
        last_eog_game_id,
        pending_update,
    })
}

#[tauri::command]
pub async fn desktop_pair(
    app: AppHandle,
    webview: WebviewWindow,
    request: Request<'_>,
    key: String,
) -> Result<(), String> {
    from_site(&webview, &request)?;
    if !key.starts_with("nxd_") || key.len() > 128 {
        return Err("올바른 PC 열쇠가 아닙니다".into());
    }
    if !device_key::save(&key) {
        return Err("PC 열쇠를 저장하지 못했습니다".into());
    }
    let state = app.state::<AppState>();
    state.paired.store(true, Ordering::SeqCst);
    // 새 열쇠의 주인은 확인 전까지 모른다
    *state.paired_user.lock().unwrap() = None;
    device_key::check(&app).await;
    Ok(())
}

#[tauri::command]
pub async fn desktop_unpair(
    app: AppHandle,
    webview: WebviewWindow,
    request: Request<'_>,
) -> Result<(), String> {
    from_site(&webview, &request)?;
    // 서버에서 이 열쇠를 먼저 폐기하고(실패해도 진행) 이 PC 에서 지운다
    device_key::revoke_on_server().await;
    device_key::clear();
    let state = app.state::<AppState>();
    state.paired.store(false, Ordering::SeqCst);
    *state.paired_user.lock().unwrap() = None;
    Ok(())
}

#[tauri::command]
pub fn desktop_open_external(
    app: AppHandle,
    webview: WebviewWindow,
    request: Request<'_>,
    url: String,
) -> Result<(), String> {
    from_site(&webview, &request)?;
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
    request: Request<'_>,
    on: bool,
) -> Result<(), String> {
    from_site(&webview, &request)?;
    let launcher = app.autolaunch();
    if on {
        launcher.enable()
    } else {
        launcher.disable()
    }
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn desktop_get_autostart(
    app: AppHandle,
    webview: WebviewWindow,
    request: Request<'_>,
) -> Result<bool, String> {
    from_site(&webview, &request)?;
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

// ── 앱 틀(제목 표시줄) 창 조작 — 부른 창 기준 ──

#[tauri::command]
pub fn desktop_window_minimize(webview: WebviewWindow, request: Request<'_>) -> Result<(), String> {
    from_site(&webview, &request)?;
    webview.minimize().map_err(|e| e.to_string())
}

/// 최대화 ↔ 원래 크기. 바뀐 뒤 최대화 상태를 돌려준다
#[tauri::command]
pub fn desktop_window_toggle_maximize(
    webview: WebviewWindow,
    request: Request<'_>,
) -> Result<bool, String> {
    from_site(&webview, &request)?;
    let maximized = webview.is_maximized().map_err(|e| e.to_string())?;
    if maximized {
        webview.unmaximize().map_err(|e| e.to_string())?;
    } else {
        webview.maximize().map_err(|e| e.to_string())?;
    }
    Ok(!maximized)
}

/// 제목 표시줄 ✕ — 기본 창 닫기와 같다(본창은 없애고 트레이에 남음, 보조 창은 그냥 닫힘)
#[tauri::command]
pub fn desktop_window_close(webview: WebviewWindow, request: Request<'_>) -> Result<(), String> {
    from_site(&webview, &request)?;
    webview.close().map_err(|e| e.to_string())
}

/// 제목 표시줄을 누른 채 끌면 창이 움직인다
#[tauri::command]
pub fn desktop_window_start_drag(
    webview: WebviewWindow,
    request: Request<'_>,
) -> Result<(), String> {
    from_site(&webview, &request)?;
    webview.start_dragging().map_err(|e| e.to_string())
}

/// 기본(윈도우) 테두리 켜고 끄기 — 본창은 기본 테두리로 시작하고, 사이트 앱 틀이 그려지면 숨긴다.
/// 사이트가 안 뜨는 상황(서버 오류·오프라인)에서도 창을 옮기고 닫을 수 있게.
#[tauri::command]
pub fn desktop_window_set_native_frame(
    webview: WebviewWindow,
    request: Request<'_>,
    show: bool,
) -> Result<(), String> {
    from_site(&webview, &request)?;
    webview.set_decorations(show).map_err(|e| e.to_string())
}

/// 창 크기 선택지 하나 — 설정 화면이 그린다
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowSizeOption {
    id: &'static str,
    width: u32,
    height: u32,
    /// 이 화면(작업 표시줄 뺀 곳)에 들어가는지 — 안 들어가면 고를 수 없다
    fits: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowSizeInfo {
    current: &'static str,
    options: Vec<WindowSizeOption>,
}

/// 본창 크기(롤 클라이언트처럼 1024×576 · 1280×720 · 1600×900) — 지금 크기와 고를 수 있는 것
#[tauri::command]
pub fn desktop_window_size(
    app: AppHandle,
    webview: WebviewWindow,
    request: Request<'_>,
) -> Result<WindowSizeInfo, String> {
    from_site(&webview, &request)?;
    let main = app
        .get_webview_window(window::MAIN)
        .ok_or("본창이 없습니다")?;
    let (ww, wh) = crate::window_size::work_area(&main);
    Ok(WindowSizeInfo {
        current: crate::window_size::current().id(),
        options: nexus_core::WindowSize::ALL
            .iter()
            .map(|size| {
                let (w, h) = size.logical();
                WindowSizeOption {
                    id: size.id(),
                    width: w as u32,
                    height: h as u32,
                    fits: size.fits(ww, wh),
                }
            })
            .collect(),
    })
}

/// 본창 크기 바꾸기 — 다음에 켤 때도 이 크기
#[tauri::command]
pub fn desktop_window_set_size(
    app: AppHandle,
    webview: WebviewWindow,
    request: Request<'_>,
    id: String,
) -> Result<(), String> {
    from_site(&webview, &request)?;
    let size = nexus_core::WindowSize::parse(&id).ok_or("모르는 크기입니다")?;
    let main = app
        .get_webview_window(window::MAIN)
        .ok_or("본창이 없습니다")?;
    crate::window_size::choose(&app, &main, size)
}

/// 제목 표시줄 「다시 시작」 — 받아 둔 새 버전을 설치하고 다시 켠다.
/// 밴픽·게임 중이면 거절한다(앱이 내려가면 결과창·밴픽 기록을 놓친다).
#[tauri::command]
pub fn desktop_install_update(
    app: AppHandle,
    webview: WebviewWindow,
    request: Request<'_>,
) -> Result<(), String> {
    from_site(&webview, &request)?;
    let phase = app.state::<AppState>().lcu.borrow().phase.clone();
    if !nexus_core::can_restart_for_update(phase.as_deref()) {
        return Err("밴픽·게임 중에는 다시 시작하지 않습니다".into());
    }
    if crate::updater::install_pending(&app, true) {
        Ok(())
    } else {
        Err("받아 둔 새 버전이 없습니다".into())
    }
}
