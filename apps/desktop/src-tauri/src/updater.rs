//! 자동 업데이트 — 켤 때와 6시간마다 GitHub Releases 의 latest.json 을 확인한다.
//! 새 버전은 받아 두고, 다음 때 설치한다(밴픽·게임 중에는 앱을 내리지 않는다):
//! - 앱을 켤 때(창을 열고 켰든 윈도우 자동 시작이든) — 받자마자 설치하고 다시 켠다
//! - 트레이 「다시 시작해 업데이트」 또는 「종료」를 누를 때
//!
//! 켜 둔 채 6시간마다 확인할 때는 받아 두기만 한다 — 쓰는 도중에 창이 사라지면 안 된다.

use crate::AppState;
use nexus_core::{should_install_update_now, UpdateTrigger};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// 켤 때 설치하기 전에 롤 클라이언트 상태(밴픽·게임 중인지)가 들어올 시간을 준다.
/// 클라이언트 찾기는 2초 간격이고, 붙은 뒤 단계가 오기까지 조금 더 걸린다.
const STARTUP_SETTLE: Duration = Duration::from_secs(6);

/// 받아 둔 업데이트
pub struct PendingUpdate {
    pub update: Update,
    pub bytes: Vec<u8>,
}

/// 켤 때 첫 확인에서 받은 업데이트는 게임·밴픽 중이 아니면 바로 설치하고 다시 켠다.
/// (2026-12-11 전에는 자동 시작으로 조용히 켜졌을 때만 그랬다 — 창을 열고 켜면 옛 버전 그대로였다)
pub fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut trigger = UpdateTrigger::Startup;
        loop {
            if let Err(error) = check_once(&app).await {
                eprintln!("[nexus] 업데이트 확인 실패: {error}");
            }
            let has_pending = app
                .state::<AppState>()
                .pending_update
                .lock()
                .unwrap()
                .is_some();
            if has_pending && trigger == UpdateTrigger::Startup {
                // 켜자마자 받았으면 클라이언트 상태를 읽을 때까지 잠깐 기다린다 — 밴픽 중 재시작 방지
                tokio::time::sleep(STARTUP_SETTLE).await;
            }
            let phase = app.state::<AppState>().lcu.borrow().phase.clone();
            if has_pending && should_install_update_now(trigger, phase.as_deref()) {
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
