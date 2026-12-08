//! 트레이 — 「넥서스 열기」「롤: 연결됨/대기 중」「게임 기록 남기기」「종료」

use crate::{window, AppState};
use nexus_lcu::{LcuConnection, LcuState};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager, Wry};
use tokio::sync::watch;

pub struct TrayItems {
    pub status: MenuItem<Wry>,
    pub record: CheckMenuItem<Wry>,
    /// 새 버전을 받아 두면 켜진다
    pub update: MenuItem<Wry>,
}

pub fn build(app: &App) -> tauri::Result<TrayItems> {
    let open = MenuItem::with_id(app, "open", "넥서스 열기", true, None::<&str>)?;
    let status = MenuItem::with_id(
        app,
        "status",
        status_label(&LcuState::default()),
        false,
        None::<&str>,
    )?;
    let record =
        CheckMenuItem::with_id(app, "record", "게임 기록 남기기", true, false, None::<&str>)?;
    let update = MenuItem::with_id(app, "update", "최신 버전", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &status, &separator, &record, &update, &quit])?;

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Nexus")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => window::show_main(app),
            "record" => {
                let state = app.state::<AppState>();
                let checked = state
                    .tray
                    .lock()
                    .unwrap()
                    .as_ref()
                    .and_then(|items| items.record.is_checked().ok())
                    .unwrap_or(false);
                state.recorder.set_enabled(checked);
            }
            "update" => {
                crate::updater::install_pending(app, true);
            }
            "quit" => crate::updater::quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                window::show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;

    Ok(TrayItems {
        status,
        record,
        update,
    })
}

fn status_label(state: &LcuState) -> &'static str {
    match state.connection {
        LcuConnection::Connected => "롤: 연결됨",
        _ => "롤: 대기 중",
    }
}

/// 롤 상태가 바뀌면 트레이 글자를 고친다
pub fn watch_status(app: AppHandle, mut lcu: watch::Receiver<LcuState>) {
    tauri::async_runtime::spawn(async move {
        while lcu.changed().await.is_ok() {
            let label = status_label(&lcu.borrow());
            if let Some(items) = app.state::<AppState>().tray.lock().unwrap().as_ref() {
                let _ = items.status.set_text(label);
            }
        }
    });
}
