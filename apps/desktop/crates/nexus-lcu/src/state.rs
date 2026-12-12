//! 이벤트를 받아 쌓는 롤 클라이언트 현재 상태 — 앱 본체가 다리(사이트)·송출(3단계)에 나눠 준다.

use crate::draft::{normalize_session, DraftPhase, LiveDraftState};
use crate::eog::{normalize_eog, EogResult};
use crate::wamp::WampEvent;
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LcuConnection {
    /// 클라이언트를 찾는 중(꺼져 있음)
    #[default]
    Searching,
    Connected,
    /// 찾았지만 웹소켓이 끊김 — 곧 다시 찾는다
    Disconnected,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct LcuState {
    pub connection: LcuConnection,
    /// 게임 흐름 단계(None·Lobby·ChampSelect·GameStart·InProgress …)
    pub phase: Option<String>,
    /// 지금 로비가 사설방인지 — 2단계 정찰은 사설방에서만 켠다
    pub is_custom: bool,
    pub draft: Option<LiveDraftState>,
    /// 마지막 사설방 게임의 결과창 — 앱 본체가 넥서스로 한 번 보낸다
    pub eog: Option<EogResult>,
}

impl LcuState {
    /// 이벤트 하나를 반영한다. 바뀐 게 있으면 true
    pub fn apply(&mut self, event: WampEvent, now_ms: i64) -> bool {
        let before = self.clone();
        match event {
            WampEvent::GameflowPhase(phase) => {
                if let Some(draft) = self.draft.as_mut() {
                    match phase.as_str() {
                        // 게임 로딩 — 최종 밴픽을 잠시 보여 줄 수 있게 남긴다
                        "GameStart" | "InProgress" => draft.phase = DraftPhase::GameStarting,
                        // 닷지·로비 복귀
                        "Lobby" | "None" => draft.phase = DraftPhase::Ended,
                        _ => {}
                    }
                }
                // 클라이언트 첫 화면(로비·게임 없음)으로 나가면 사설방 표시를 끈다
                if phase == "None" {
                    self.is_custom = false;
                }
                self.phase = Some(phase);
            }
            WampEvent::ChampSelectSession(Some(session)) => {
                if let Some(mut draft) = normalize_session(&session, now_ms) {
                    // 사설방(내전)이 아니면 누가 누군지는 내보내지 않는다 — 챔피언·밴만
                    if !self.is_custom {
                        draft.strip_identities();
                    }
                    self.draft = Some(draft);
                }
            }
            WampEvent::ChampSelectSession(None) => {
                // 게임 시작으로 끝난 밴픽은 남기고, 그 밖(닷지 등)은 끝남으로
                if let Some(draft) = self.draft.as_mut() {
                    if draft.phase != DraftPhase::GameStarting {
                        draft.phase = DraftPhase::Ended;
                    }
                }
            }
            WampEvent::EndOfGame(Some(block)) => {
                // 사설방 결과창만 남긴다(normalize_eog 가 판정). 지워짐(None)은 무시 — 마지막 값 유지
                if let Some(eog) = normalize_eog(&block) {
                    self.eog = Some(eog);
                }
            }
            WampEvent::EndOfGame(None) => {}
            // 사설방 챔피언 선택이 시작되면 롤이 로비를 지운다(12-12 실기) — 지워짐은 무시하고
            // 그 판이 끝날 때까지 유지한다. 새 로비가 생기면 그 로비로 다시 정한다.
            WampEvent::Lobby(None) => {}
            // 게임 정보 — 게임 중(GameStart·InProgress·Reconnect)이고 번호가 있을 때만 그 게임의 사설방 표시를 믿는다.
            // 친구 목록 관전처럼 로비가 없어도 사설방인지 알 수 있다. 그 밖의 단계는 로비 판단을 따른다 —
            // 사설방 뒤 랭크 로비에서 지난 판 게임 정보가 늦게 와 사설방이 다시 켜지면 랭크 밴픽 이름이 나간다.
            WampEvent::GameflowSession(Some(session)) => {
                let phase = session
                    .get("phase")
                    .and_then(Value::as_str)
                    .or(self.phase.as_deref());
                let in_game = matches!(phase, Some("GameStart" | "InProgress" | "Reconnect"));
                let game = session.get("gameData");
                let game_id = game
                    .and_then(|g| g.get("gameId"))
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                let custom = game
                    .and_then(|g| g.get("isCustomGame"))
                    .and_then(Value::as_bool);
                if let (true, true, Some(custom)) = (in_game, game_id > 0, custom) {
                    self.is_custom = custom;
                }
            }
            WampEvent::GameflowSession(None) => {}
            WampEvent::Lobby(Some(lobby)) => {
                self.is_custom = lobby
                    .get("gameConfig")
                    .and_then(|c| c.get("isCustom"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
            }
        }
        *self != before
    }
}
