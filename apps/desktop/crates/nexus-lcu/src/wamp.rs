//! LCU 웹소켓은 WAMP 1.0 형식. 구독은 `[5, "이벤트"]`, 이벤트는 `[8, "이벤트", {data, eventType, uri}]`.

use serde_json::Value;

const GAMEFLOW_PHASE: &str = "OnJsonApiEvent_lol-gameflow_v1_gameflow-phase";
const CHAMP_SELECT_SESSION: &str = "OnJsonApiEvent_lol-champ-select_v1_session";
const LOBBY: &str = "OnJsonApiEvent_lol-lobby_v2_lobby";
const END_OF_GAME: &str = "OnJsonApiEvent_lol-end-of-game_v1_eog-stats-block";
/// 게임 정보 — 친구 목록 관전처럼 로비가 없을 때 사설방인지 여기서 본다
const GAMEFLOW_SESSION: &str = "OnJsonApiEvent_lol-gameflow_v1_session";

/// 우리가 쓰는 이벤트만. 데이터가 `None` 이면 지워짐(Delete)
#[derive(Debug, Clone, PartialEq)]
pub enum WampEvent {
    GameflowPhase(String),
    ChampSelectSession(Option<Value>),
    Lobby(Option<Value>),
    /// 게임 종료 결과창
    EndOfGame(Option<Value>),
    /// 게임 정보(`/lol-gameflow/v1/session`)
    GameflowSession(Option<Value>),
}

/// 접속 직후 보낼 구독 메시지 5개
pub fn subscribe_messages() -> Vec<String> {
    [
        GAMEFLOW_PHASE,
        CHAMP_SELECT_SESSION,
        LOBBY,
        END_OF_GAME,
        GAMEFLOW_SESSION,
    ]
    .iter()
    .map(|e| format!("[5,\"{e}\"]"))
    .collect()
}

/// 이벤트 메시지 해석. 모르는 이벤트·깨진 메시지는 `None`
pub fn parse_wamp_message(text: &str) -> Option<WampEvent> {
    let msg: Value = serde_json::from_str(text).ok()?;
    let arr = msg.as_array()?;
    if arr.len() < 3 || arr[0].as_i64() != Some(8) {
        return None;
    }
    let payload = &arr[2];
    let deleted = payload.get("eventType").and_then(Value::as_str) == Some("Delete");
    let data = payload
        .get("data")
        .cloned()
        .filter(|d| !d.is_null() && !deleted);
    match arr[1].as_str()? {
        GAMEFLOW_PHASE => data
            .and_then(|d| d.as_str().map(str::to_string))
            .map(WampEvent::GameflowPhase),
        CHAMP_SELECT_SESSION => Some(WampEvent::ChampSelectSession(data)),
        LOBBY => Some(WampEvent::Lobby(data)),
        END_OF_GAME => Some(WampEvent::EndOfGame(data)),
        GAMEFLOW_SESSION => Some(WampEvent::GameflowSession(data)),
        _ => None,
    }
}
