//! 친구창 롤 활동 보내기 — 밴픽·게임을 시작하고 끝낼 때, 그리고 그동안 1분마다 넥서스에 알린다.
//! 서버는 3분 넘게 소식이 없으면 지운다(앱이 꺼지거나 PC 가 잠들어도 「게임 중」이 남지 않게).
//! 롤 게임 흐름 단계와 사설방 여부만 보낸다 — 챔피언·상대 정보는 보내지 않는다.

use crate::{device_key, window};
use nexus_core::{lol_activity, LolActivity};
use nexus_lcu::LcuState;
use std::time::Duration;
use tokio::sync::watch;

const HEARTBEAT: Duration = Duration::from_secs(60);

pub fn spawn(mut lcu: watch::Receiver<LcuState>) {
    tauri::async_runtime::spawn(async move {
        let current = |lcu: &watch::Receiver<LcuState>| {
            let s = lcu.borrow();
            lol_activity(s.phase.as_deref(), s.is_custom)
        };
        let mut last: Option<LolActivity> = None;
        loop {
            // 상태가 바뀌거나, 활동 중이면 1분마다 다시 알린다
            let changed = tokio::select! {
                r = lcu.changed() => { if r.is_err() { break; } true }
                _ = tokio::time::sleep(HEARTBEAT) => false,
            };
            let now = current(&lcu);
            if changed && now == last {
                continue;
            }
            if !changed && now.is_none() {
                continue;
            }
            last = now;
            // 짝이 없으면(로그인 전) 보내지 않는다
            if let Some(key) = device_key::load() {
                post(&key, now).await;
            }
        }
    });
}

async fn post(key: &str, activity: Option<LolActivity>) {
    let Ok(url) = window::site_url().join("/api/desktop/presence") else {
        return;
    };
    let _ = reqwest::Client::new()
        .post(url)
        .header("Authorization", format!("Device {key}"))
        .json(&serde_json::json!({ "lol": activity }))
        .timeout(Duration::from_secs(10))
        .send()
        .await;
}
