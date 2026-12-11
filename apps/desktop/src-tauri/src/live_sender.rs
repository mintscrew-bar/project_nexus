//! 방송 경기 중 오버레이 보내기 — 사설방 게임을 **관전 중**일 때 롤 실시간 데이터를 1초마다 넥서스로.
//! (docs/features/2026-12-08-live-match-official-record-design.md 「실시간 경기 오버레이」)
//!
//! - 플레이 중이면 보내지 않는다(방송인이 직접 뛸 땐 오버레이를 숨긴다 — 설계 결정).
//! - 사설방이 아니면 보내지 않는다(랭크 관전이 방송에 뜨지 않게).
//! - 서버가 「송출 중인 방 없음」이라고 하면 15초에 한 번만.
//!
//! 공개 API(https://127.0.0.1:2999/liveclientdata/allgamedata)만 읽는다 — 메모리 읽기 없음.

use crate::{device_key, window};
use nexus_lcu::{normalize_live, LcuState, LiveGameState};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::watch;

const URL: &str = "https://127.0.0.1:2999/liveclientdata/allgamedata";
const EVERY: Duration = Duration::from_secs(1);
/// 송출 중인 방이 없을 때 다시 보내 보는 간격
const IDLE_GAP: Duration = Duration::from_secs(15);

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

pub fn spawn(lcu: watch::Receiver<LcuState>) {
    tauri::async_runtime::spawn(async move {
        // 127.0.0.1 롤 게임 클라이언트 전용 — 자체 서명 인증서라 검사하지 않는다. 다른 연결에는 쓰지 않는다
        let Ok(game) = reqwest::Client::builder()
            .danger_accept_invalid_certs(true)
            .timeout(Duration::from_secs(2))
            .build()
        else {
            return;
        };
        let nexus = reqwest::Client::new();
        let mut delivered = true;
        let mut last_post: Option<Instant> = None;
        loop {
            tokio::time::sleep(EVERY).await;
            let (in_game, custom) = {
                let s = lcu.borrow();
                (s.phase.as_deref() == Some("InProgress"), s.is_custom)
            };
            if !in_game || !custom {
                delivered = true;
                continue;
            }
            if !delivered && last_post.is_some_and(|t| t.elapsed() < IDLE_GAP) {
                continue;
            }
            let Some(state) = read_game(&game).await else {
                continue;
            };
            if !state.spectating {
                continue;
            }
            // 짝이 없으면(로그인 전) 보내지 않는다
            let Some(key) = device_key::load() else {
                continue;
            };
            last_post = Some(Instant::now());
            if let Some(ok) = post(&nexus, &key, &state).await {
                delivered = ok;
            }
        }
    });
}

async fn read_game(http: &reqwest::Client) -> Option<LiveGameState> {
    let res = http.get(URL).send().await.ok()?;
    if !res.status().is_success() {
        return None;
    }
    let body: serde_json::Value = res.json().await.ok()?;
    normalize_live(&body, now_ms())
}

/// 보내고 서버 응답의 delivered 를 돌려준다(응답을 못 받으면 None)
async fn post(http: &reqwest::Client, key: &str, state: &LiveGameState) -> Option<bool> {
    let url = window::site_url().join("/api/desktop/live").ok()?;
    let res = http
        .post(url)
        .header("Authorization", format!("Device {key}"))
        .json(state)
        .timeout(Duration::from_secs(3))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return Some(false);
    }
    let body: serde_json::Value = res.json().await.ok()?;
    Some(body.get("delivered").and_then(|v| v.as_bool()) == Some(true))
}
