//! 자동 업데이트 — 켤 때와 6시간마다 GitHub Releases 의 latest.json 을 확인한다.
//! 새 버전은 받아 두고, 다음 때 설치한다(밴픽·게임 중에는 앱을 내리지 않는다):
//! - 앱을 켤 때 — 받자마자 설치하고 새 버전으로 연다.
//!   직접 켜면 작은 시작 창(splash)이 먼저 떠서 확인·받기·설치를 보여 주고, 끝나면 본창을 연다.
//!   윈도우 자동 시작(창 없이)이면 조용히 같은 일을 한다.
//! - 트레이 「다시 시작해 업데이트」·제목 줄 「다시 시작」 또는 「종료」를 누를 때
//!
//! 켜 둔 채 6시간마다 확인할 때는 받아 두기만 한다 — 쓰는 도중에 창이 사라지면 안 된다.
//! nexus:// 링크로 켜졌을 때도 받아 두기만 한다 — 링크로 가려던 화면이 먼저다.

use crate::splash::{self, SplashState};
use crate::AppState;
use nexus_core::{download_percent, should_install_update_now, UpdateTrigger};
use nexus_lcu::LcuConnection;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);
/// 켤 때 확인이 이보다 오래 걸리면(서버·네트워크 문제) 건너뛰고 본창을 연다 — 시작 창에 갇히지 않게
const STARTUP_CHECK_TIMEOUT: Duration = Duration::from_secs(6);
/// 켤 때 내려받기가 이보다 오래 걸리면 포기하고 본창을 연다(다음 확인 때 다시 받는다)
const STARTUP_DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(120);
/// 설치 전에 롤 클라이언트 상태(밴픽·게임 중인지)를 기다리는 최대 시간
const PHASE_WAIT_MAX: Duration = Duration::from_secs(6);
/// 클라이언트를 이만큼 찾아도 없으면 롤이 꺼져 있는 것(찾기는 2초 간격)
const NO_CLIENT_AFTER: Duration = Duration::from_millis(2500);

/// 받아 둔 업데이트
pub struct PendingUpdate {
    pub update: Update,
    pub bytes: Vec<u8>,
}

/// 앱이 어떻게 켜졌는지
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum StartMode {
    /// 직접 켬 — 시작 창을 띄우고, 끝나면 본창을 연다
    Window,
    /// 윈도우 자동 시작 — 창 없이
    Hidden,
    /// nexus:// 링크 — 링크 화면이 이미 열렸다. 받아 두기만
    Link,
}

pub fn spawn(app: AppHandle, mode: StartMode) {
    tauri::async_runtime::spawn(async move {
        startup(&app, mode).await;
        loop {
            tokio::time::sleep(CHECK_EVERY).await;
            // 쓰는 중에는 받아 두기만(should_install_update_now(Periodic, _) == false) —
            // 설치는 사용자가 「다시 시작」·「종료」를 누를 때
            if let Err(error) = fetch(&app, |_| {}).await {
                eprintln!("[nexus] 업데이트 확인 실패: {error}");
            }
        }
    });
}

/// 켤 때 — 확인 → (있으면) 받기 → 게임·밴픽 중이 아니면 설치하고 새 버전으로. 아니면 본창을 연다.
async fn startup(app: &AppHandle, mode: StartMode) {
    let window = if mode == StartMode::Window {
        splash::open(app)
    } else {
        None
    };
    if let Some(w) = &window {
        splash::show(w, SplashState::Checking);
    }

    let mut last_pct: Option<Option<u8>> = None;
    let progress = |pct: Option<u8>| {
        // 같은 값이면 화면에 다시 보내지 않는다(조각마다 불린다)
        if last_pct == Some(pct) {
            return;
        }
        last_pct = Some(pct);
        if let Some(w) = &window {
            if let Some(to) = pending_version(app) {
                splash::show(w, SplashState::Downloading { to: &to, pct });
            }
        }
    };
    let found = tokio::time::timeout(
        STARTUP_CHECK_TIMEOUT + STARTUP_DOWNLOAD_TIMEOUT,
        fetch_with_check_timeout(app, &window, progress),
    )
    .await;
    match found {
        Ok(Err(error)) => eprintln!("[nexus] 업데이트 확인 실패: {error}"),
        Err(_) => {
            eprintln!("[nexus] 업데이트 확인·받기가 너무 오래 걸려 건너뜀");
            *app.state::<AppState>().downloading.lock().unwrap() = None;
        }
        Ok(Ok(())) => {}
    }

    let ready = app
        .state::<AppState>()
        .pending_update
        .lock()
        .unwrap()
        .as_ref()
        .map(|p| p.update.version.clone());
    if let Some(version) = ready.filter(|_| mode != StartMode::Link) {
        let phase = settled_phase(app).await;
        if should_install_update_now(UpdateTrigger::Startup, phase.as_deref()) {
            if let Some(w) = &window {
                splash::show(w, SplashState::Installing { to: &version });
                // 「설치 중」이 그려질 틈 — 설치가 시작되면 앱이 곧 내려간다
                tokio::time::sleep(Duration::from_millis(400)).await;
            }
            if install_pending(app, true) {
                return;
            }
        }
    }

    splash::close(window);
    if mode == StartMode::Window {
        crate::window::show_main(app);
    }
}

/// 받는 중인 버전 — 진행 막대 옆 「v0.1.8 → v0.1.9」
fn pending_version(app: &AppHandle) -> Option<String> {
    app.state::<AppState>().downloading.lock().unwrap().clone()
}

/// 확인만 짧게 끊고(6초), 받기는 진행 막대를 보이며 끝까지
async fn fetch_with_check_timeout(
    app: &AppHandle,
    window: &Option<tauri::WebviewWindow>,
    progress: impl FnMut(Option<u8>),
) -> tauri_plugin_updater::Result<()> {
    let state = app.state::<AppState>();
    if state.pending_update.lock().unwrap().is_some() {
        return Ok(());
    }
    let Ok(checked) = tokio::time::timeout(STARTUP_CHECK_TIMEOUT, app.updater()?.check()).await
    else {
        eprintln!("[nexus] 업데이트 확인이 6초 넘게 걸려 건너뜀");
        return Ok(());
    };
    let Some(update) = checked? else {
        return Ok(());
    };
    if let Some(w) = window {
        splash::show(
            w,
            SplashState::Downloading {
                to: &update.version,
                pct: None,
            },
        );
    }
    download(app, update, progress).await
}

/// 6시간마다 — 확인하고 있으면 받아 둔다
async fn fetch(
    app: &AppHandle,
    progress: impl FnMut(Option<u8>),
) -> tauri_plugin_updater::Result<()> {
    let state = app.state::<AppState>();
    if state.pending_update.lock().unwrap().is_some() {
        return Ok(());
    }
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };
    download(app, update, progress).await
}

/// 받아서 보관하고 트레이 「다시 시작해 업데이트」를 켠다
async fn download(
    app: &AppHandle,
    update: Update,
    mut progress: impl FnMut(Option<u8>),
) -> tauri_plugin_updater::Result<()> {
    let state = app.state::<AppState>();
    *state.downloading.lock().unwrap() = Some(update.version.clone());
    let mut received: u64 = 0;
    let result = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                progress(download_percent(received, total));
            },
            || {},
        )
        .await;
    *state.downloading.lock().unwrap() = None;
    let bytes = result?;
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

/// 설치해도 되는지 판단할 롤 단계 — 단계가 들어오거나, 클라이언트가 없다고 볼 만큼 지나거나, 6초까지
async fn settled_phase(app: &AppHandle) -> Option<String> {
    let started = Instant::now();
    loop {
        let (connection, phase) = {
            let lcu = app.state::<AppState>().lcu.borrow().clone();
            (lcu.connection, lcu.phase)
        };
        if phase.is_some() {
            return phase;
        }
        let waited = started.elapsed();
        if waited >= PHASE_WAIT_MAX
            || (connection != LcuConnection::Connected && waited >= NO_CLIENT_AFTER)
        {
            return None;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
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
