//! 게임 종료 결과창 보내기 — 사설방 게임이 끝나면 넥서스로 한 번 보낸다(방송용 임시 결과).
//! 공식 기록과는 무관하다(docs/features/2026-12-07-instant-result-design.md).

use crate::{device_key, window};
use nexus_lcu::{EogResult, LcuState};
use std::time::Duration;
use tauri::AppHandle;
use tokio::sync::watch;

const RETRY_AFTER: Duration = Duration::from_secs(30);

pub fn spawn(_app: AppHandle, mut lcu: watch::Receiver<LcuState>) {
    tauri::async_runtime::spawn(async move {
        // 같은 판은 한 번만 보낸다
        let mut last_sent: Option<i64> = None;
        while lcu.changed().await.is_ok() {
            let Some(eog) = lcu.borrow().eog.clone() else {
                continue;
            };
            if last_sent == Some(eog.game_id) {
                continue;
            }
            last_sent = Some(eog.game_id);
            // 짝이 없으면(로그인 전) 보내지 않는다
            let Some(key) = device_key::load() else {
                continue;
            };
            if !post(&key, &eog).await {
                tokio::time::sleep(RETRY_AFTER).await;
                let _ = post(&key, &eog).await;
            }
        }
    });
}

async fn post(key: &str, eog: &EogResult) -> bool {
    let Ok(url) = window::site_url().join("/api/desktop/eog") else {
        return false;
    };
    match reqwest::Client::new()
        .post(url)
        .header("Authorization", format!("Device {key}"))
        .json(eog)
        .timeout(Duration::from_secs(10))
        .send()
        .await
    {
        Ok(res) => res.status().is_success(),
        Err(_) => false,
    }
}
