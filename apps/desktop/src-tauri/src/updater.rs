//! 자동 업데이트 — 켤 때와 6시간마다 GitHub Releases 의 latest.json 을 확인한다.
//! 새 버전은 받아 두고, 다음 때 설치한다(밴픽·내전 중에는 앱을 내리지 않는다):
//! - 트레이 「다시 시작해 업데이트」 또는 「종료」를 누를 때
//! - 윈도우 자동 시작으로 조용히 켜졌을 때(게임·밴픽 중이 아니면) — 재부팅 뒤 자연스럽게 새 버전으로

use crate::AppState;
use nexus_core::{should_install_update_now, UpdateTrigger};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// 받아 둔 업데이트
pub struct PendingUpdate {
    pub update: Update,
    pub bytes: Vec<u8>,
}

/// `hidden_start` — 자동 시작으로 창 없이 켜졌는지. 그때 받은 업데이트는 게임 중이 아니면 바로 설치한다
pub fn spawn(app: AppHandle, hidden_start: bool) {
    tauri::async_runtime::spawn(async move {
        let mut trigger = if hidden_start {
            UpdateTrigger::HiddenStartup
        } else {
            UpdateTrigger::Periodic
        };
        loop {
            if let Err(error) = check_once(&app).await {
                eprintln!("[nexus] 업데이트 확인 실패: {error}");
            }
            let phase = app.state::<AppState>().lcu.borrow().phase.clone();
            if should_install_update_now(trigger, phase.as_deref()) {
                install_pending(&app, true);
            }
            trigger = UpdateTrigger::Periodic;
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}

async fn check_once(app: &AppHandle) -> tauri_plugin_updater::Result<()> {
    let state = app.state::<AppState>();
    if state.pending_update.lock().unwrap().is_some() {
        return Ok(());
    }
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };
    let bytes = update.download(|_, _| {}, || {}).await?;
    let version = update.version.clone();
    *state.pending_update.lock().unwrap() = Some(PendingUpdate { update, bytes });
    if let Some(items) = state.tray.lock().unwrap().as_ref() {
        let _ = items
            .update
            .set_text(format!("다시 시작해 업데이트 (v{version})"));
        let _ = items.update.set_enabled(true);
    }
    Ok(())
}

/// 받아 둔 업데이트를 설치한다. `restart` 면 설치 뒤 다시 켜고, 아니면(종료) 그대로 끝낸다.
/// 받아 둔 게 없으면 false.
pub fn install_pending(app: &AppHandle, restart: bool) -> bool {
    let pending = app
        .state::<AppState>()
        .pending_update
        .lock()
        .unwrap()
        .take();
    let Some(PendingUpdate { update, bytes }) = pending else {
        return false;
    };
    if let Err(error) = update.install(bytes) {
        eprintln!("[nexus] 업데이트 설치 실패: {error}");
        return false;
    }
    if restart {
        app.restart();
    }
    true
}

/// 트레이 「종료」 — 받아 둔 업데이트가 있으면 설치하고 끝낸다
pub fn quit(app: &AppHandle) {
    // 종료는 언제든 설치해도 된다(should_install_update_now(Quit, _) == true)
    install_pending(app, false);
    app.exit(0);
}
