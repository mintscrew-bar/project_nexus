//! PC 열쇠 보관·확인 — 윈도우 자격 증명 보관함에 둔다. 원문은 사이트가 발급받아 다리로 넘겨준다.

use crate::{window, AppState};
use nexus_core::{handle_me_response, KeyCheck};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const SERVICE: &str = "Nexus Desktop";
const ACCOUNT: &str = "device-key";
/// 열쇠가 살아 있는지 확인하는 간격
const CHECK_EVERY: Duration = Duration::from_secs(30 * 60);

fn entry() -> Option<keyring::Entry> {
    keyring::Entry::new(SERVICE, ACCOUNT).ok()
}

pub fn load() -> Option<String> {
    entry()?.get_password().ok().filter(|k| !k.is_empty())
}

pub fn save(key: &str) -> bool {
    entry().is_some_and(|e| e.set_password(key).is_ok())
}

pub fn clear() {
    if let Some(e) = entry() {
        let _ = e.delete_credential();
    }
}

/// `GET /api/desktop/me` 로 열쇠 확인. 끊긴 열쇠면 보관함을 비우고 짝 없음으로 — 사이트가 다시 맺는다.
pub async fn check(app: &AppHandle) {
    let Some(key) = load() else {
        app.state::<AppState>()
            .paired
            .store(false, Ordering::SeqCst);
        return;
    };
    let Ok(url) = window::site_url().join("/api/desktop/me") else {
        return;
    };
    let status = match reqwest::Client::new()
        .get(url)
        .header("Authorization", format!("Device {key}"))
        .timeout(Duration::from_secs(10))
        .send()
        .await
    {
        Ok(res) => res.status().as_u16(),
        Err(_) => 0,
    };
    match handle_me_response(status) {
        KeyCheck::Valid => app.state::<AppState>().paired.store(true, Ordering::SeqCst),
        KeyCheck::Revoked => {
            clear();
            app.state::<AppState>()
                .paired
                .store(false, Ordering::SeqCst);
        }
        // 서버 오류·네트워크 — 열쇠는 그대로 둔다
        KeyCheck::Unknown => {}
    }
}

/// 시작할 때 한 번, 이후 30분마다
pub fn spawn_periodic_check(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            check(&app).await;
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}
