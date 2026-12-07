//! 자동 업데이트 — 켤 때와 6시간마다 GitHub Releases 의 latest.json 을 확인한다.
//! 새 버전은 받아 두기만 하고, 트레이 「다시 시작해 업데이트」를 누르면 설치한다(밴픽·내전 중에 끊기지 않게).

use crate::AppState;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// 받아 둔 업데이트
pub struct PendingUpdate {
    pub update: Update,
    pub bytes: Vec<u8>,
}

pub fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            if let Err(error) = check_once(&app).await {
                eprintln!("[nexus] 업데이트 확인 실패: {error}");
            }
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

/// 트레이에서 누르면 — 받아 둔 업데이트를 설치하고 다시 시작한다
pub fn install_pending(app: &AppHandle) {
    let pending = app
        .state::<AppState>()
        .pending_update
        .lock()
        .unwrap()
        .take();
    let Some(PendingUpdate { update, bytes }) = pending else {
        return;
    };
    if let Err(error) = update.install(bytes) {
        eprintln!("[nexus] 업데이트 설치 실패: {error}");
        return;
    }
    app.restart();
}
