//! 기록 모드 — 게임 중(플레이·관전) 롤 게임 클라이언트 실시간 데이터를 10초마다 저장한다.
//! 3단계(방송 경기 중 화면) 설계 전에, 관전 중에도 어떤 값이 나오는지 실기로 확인하려는 용도.
//! 공개 API(https://127.0.0.1:2999/liveclientdata/allgamedata)만 읽는다 — 메모리 읽기 없음.

use crate::recorder::Recorder;
use nexus_core::should_record_live_client;
use nexus_lcu::LcuState;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::watch;

const URL: &str = "https://127.0.0.1:2999/liveclientdata/allgamedata";

pub fn spawn(rx: watch::Receiver<LcuState>, recorder: Arc<Recorder>) {
    tauri::async_runtime::spawn(async move {
        // 127.0.0.1 롤 게임 클라이언트 전용 — 자체 서명 인증서라 검사하지 않는다. 다른 연결에는 쓰지 않는다
        let Ok(http) = reqwest::Client::builder()
            .danger_accept_invalid_certs(true)
            .timeout(Duration::from_secs(3))
            .build()
        else {
            return;
        };
        loop {
            tokio::time::sleep(Duration::from_secs(10)).await;
            let phase = rx.borrow().phase.clone();
            if !should_record_live_client(recorder.is_enabled(), phase.as_deref()) {
                continue;
            }
            let Ok(res) = http.get(URL).send().await else {
                recorder.record(r#"{"liveclient":null,"error":"unreachable"}"#);
                continue;
            };
            let status = res.status().as_u16();
            let body = res.text().await.unwrap_or_default();
            // 한 줄 JSON — {"liveclient": <원본>, "status": 200, "phase": "InProgress"}
            let line = serde_json::json!({
                "liveclient": serde_json::from_str::<serde_json::Value>(&body).unwrap_or(serde_json::Value::String(body)),
                "status": status,
                "phase": phase,
            });
            recorder.record(&line.to_string());
        }
    });
}
