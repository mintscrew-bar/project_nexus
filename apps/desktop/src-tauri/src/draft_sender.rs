//! 방송 밴픽 보내기 — 사설방 챔피언 선택을 넥서스로 보내 방송 오버레이가 실시간으로 그리게 한다
//! (docs/features/2026-12-07-live-draft-overlay-design.md, 인증은 PC 열쇠).
//!
//! 언제 보낼지는 `nexus_lcu::draft_send_decision`(바뀌면 초당 4번까지, 밴픽 동안 5초마다,
//! 송출 중인 방이 없다고 하면 15초마다). 사설방이 아니면 보내지 않는다 — 랭크 밴픽이 방송에 뜨지 않게
//! (보내던 밴픽의 「끝남」만 예외 — `draft_for_send`).

use crate::{device_key, window};
use nexus_lcu::{
    draft_for_send, draft_send_decision, fresh_for_send, LcuState, LiveDraftState, SendDecision,
};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::watch;

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

pub fn spawn(mut lcu: watch::Receiver<LcuState>) {
    tauri::async_runtime::spawn(async move {
        let mut last_sent: Option<LiveDraftState> = None;
        let mut last_at: Option<Instant> = None;
        // 마지막 응답이 「오버레이로 보냄」이었는지 — 아니면(송출 중인 방 없음) 천천히 보낸다
        let mut delivered = true;
        // 다음에 다시 판단할 때(바뀐 게 없으면 롤 상태 변화만 기다린다)
        let mut wait: Option<Duration> = None;
        loop {
            match wait {
                Some(d) => {
                    tokio::select! {
                        r = lcu.changed() => { if r.is_err() { break; } }
                        _ = tokio::time::sleep(d) => {}
                    }
                }
                None => {
                    if lcu.changed().await.is_err() {
                        break;
                    }
                }
            }
            let draft = draft_for_send(&lcu.borrow(), last_sent.as_ref());
            let Some(draft) = draft else {
                // 보내던 게 없다 — 다음 사설방 밴픽은 처음부터, 랭크 밴픽의 끝남은 보내지 않게
                last_sent = None;
                wait = None;
                continue;
            };
            let since = last_at.map(|t| t.elapsed().as_millis() as u64);
            match draft_send_decision(&draft, last_sent.as_ref(), since, delivered) {
                SendDecision::Never => {
                    wait = None;
                    continue;
                }
                SendDecision::After(ms) => {
                    wait = Some(Duration::from_millis(ms));
                    continue;
                }
                SendDecision::Now => {}
            }
            // 짝이 없으면(로그인 전) 보내지 않는다
            let Some(key) = device_key::load() else {
                wait = None;
                continue;
            };
            // 응답을 못 받으면(네트워크) 이전 판단을 그대로 둔다
            if let Some(ok) = post(&key, &fresh_for_send(&draft, now_ms())).await {
                delivered = ok;
            }
            last_sent = Some(draft.clone());
            last_at = Some(Instant::now());
            // 바로 다음 판단(살아 있음 5초 등)을 예약한다
            wait = match draft_send_decision(&draft, last_sent.as_ref(), Some(0), delivered) {
                SendDecision::After(ms) => Some(Duration::from_millis(ms)),
                _ => None,
            };
        }
    });
}

/// 보내고 서버 응답의 delivered 를 돌려준다(응답을 못 받으면 None)
async fn post(key: &str, draft: &LiveDraftState) -> Option<bool> {
    let url = window::site_url().join("/api/desktop/draft").ok()?;
    let res = reqwest::Client::new()
        .post(url)
        .header("Authorization", format!("Device {key}"))
        .json(draft)
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        // 열쇠 문제·검사 실패 등 — 오버레이로 가지 않았다
        return Some(false);
    }
    let body: serde_json::Value = res.json().await.ok()?;
    Some(body.get("delivered").and_then(|v| v.as_bool()) == Some(true))
}
