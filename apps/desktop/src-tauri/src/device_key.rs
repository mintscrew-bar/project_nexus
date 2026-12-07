//! PC 열쇠 보관·확인 — 윈도우 자격 증명 보관함에 둔다. 원문은 사이트가 발급받아 다리로 넘겨준다.

use crate::{window, AppState};
use nexus_core::{handle_me_response, me_user_id, KeyCheck};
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
    let state = app.state::<AppState>();
    let Some(key) = load() else {
        state.paired.store(false, Ordering::SeqCst);
        *state.paired_user.lock().unwrap() = None;
        return;
    };
    let Ok(url) = window::site_url().join("/api/desktop/me") else {
        return;
    };
    let (status, body) = match reqwest::Client::new()
        .get(url)
        .header("Authorization", format!("Device {key}"))
        .timeout(Duration::from_secs(10))
        .send()
        .await
    {
        Ok(res) => {
            let status = res.status().as_u16();
            (status, res.text().await.unwrap_or_default())
        }
        Err(_) => (0, String::new()),
    };
    match handle_me_response(status) {
        KeyCheck::Valid => {
            state.paired.store(true, Ordering::SeqCst);
            // 누구와 짝인지 — 사이트가 지금 로그인 계정과 비교해 다시 맺을지 정한다
            *state.paired_user.lock().unwrap() = me_user_id(&body);
        }
        KeyCheck::Revoked => {
            clear();
            state.paired.store(false, Ordering::SeqCst);
            *state.paired_user.lock().unwrap() = None;
        }
        // 서버 오류·네트워크 — 열쇠는 그대로 둔다
        KeyCheck::Unknown => {}
    }
}

/// 짝을 풀 때 — 서버에 이 열쇠를 스스로 폐기하라고 알린다(사이트에 누가 로그인해 있든 된다).
/// 실패해도(서버 불통) 넘어간다 — 열쇠는 어차피 이 PC 에서 지워지고 설정의 「연결된 PC」에서 끊을 수 있다.
pub async fn revoke_on_server() {
    let Some(key) = load() else {
        return;
    };
    let Ok(url) = window::site_url().join("/api/desktop/me") else {
        return;
    };
    let _ = reqwest::Client::new()
        .delete(url)
        .header("Authorization", format!("Device {key}"))
        .timeout(Duration::from_secs(5))
        .send()
        .await;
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
