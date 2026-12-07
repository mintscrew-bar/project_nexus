//! 챔피언 선택 세션 → 넥서스 밴픽 형식.
//! 형식은 `docs/features/2026-12-07-live-draft-overlay-design.md` 의 `LiveDraftState`(TS)와 같다.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;

const BAN_SLOTS: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DraftPhase {
    Planning,
    BanPick,
    Finalization,
    GameStarting,
    Ended,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Blue,
    Red,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ActionType {
    Ban,
    Pick,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDraftPlayer {
    pub cell_id: i64,
    /// 숨김 처리된 경우 None
    pub puuid: Option<String>,
    pub game_name: Option<String>,
    pub tag_line: Option<String>,
    /// assignedPosition — 사설방은 대개 비어 있다
    pub position: Option<String>,
    /// 확정 픽
    pub champion_id: Option<u32>,
    /// 선택 중(호버) 챔피언
    pub intent_id: Option<u32>,
    pub is_acting: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDraftSide {
    /// 챔피언 숫자 id, 항상 5칸, 빈 칸 None
    pub bans: Vec<Option<u32>>,
    pub players: Vec<LiveDraftPlayer>,
}

impl LiveDraftState {
    /// 계정 정보(puuid·이름·태그)를 전부 지운다 — 사설방이 아닌 밴픽용
    pub fn strip_identities(&mut self) {
        for p in self
            .blue
            .players
            .iter_mut()
            .chain(self.red.players.iter_mut())
        {
            p.puuid = None;
            p.game_name = None;
            p.tag_line = None;
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDraftState {
    pub phase: DraftPhase,
    /// 이번 차례 남은 시간(보낸 시각 기준)
    pub time_left_ms: i64,
    /// 정규화한 시각(epoch ms) — 서버가 받은 시각으로 다시 맞춘다
    pub sent_at: i64,
    pub acting_side: Option<Side>,
    pub acting_type: Option<ActionType>,
    pub blue: LiveDraftSide,
    pub red: LiveDraftSide,
}

fn non_zero(v: Option<&Value>) -> Option<u32> {
    v.and_then(Value::as_u64)
        .filter(|&n| n > 0)
        .and_then(|n| u32::try_from(n).ok())
}

fn non_empty(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn side_of_team(team: i64) -> Option<Side> {
    match team {
        1 => Some(Side::Blue),
        2 => Some(Side::Red),
        _ => None,
    }
}

/// LCU `/lol-champ-select/v1/session` → 넥서스 형식. 칸 정보가 없으면 None.
///
/// 진영은 각 칸의 `team`(1=블루, 2=레드)으로만 나눈다 — 관전자는 `myTeam`/`theirTeam` 이
/// 자기 팀 기준이 아닐 수 있다. 밴은 완료된 ban 행동을 순서대로, 행동한 칸의 진영에 넣는다.
pub fn normalize_session(session: &Value, now_ms: i64) -> Option<LiveDraftState> {
    let cells: Vec<&Value> = ["myTeam", "theirTeam"]
        .iter()
        .filter_map(|k| session.get(*k).and_then(Value::as_array))
        .flatten()
        .collect();
    if cells.is_empty() {
        return None;
    }

    // 칸 → 진영
    let mut cell_side: HashMap<i64, Side> = HashMap::new();
    for cell in &cells {
        if let (Some(id), Some(side)) = (
            cell.get("cellId").and_then(Value::as_i64),
            cell.get("team")
                .and_then(Value::as_i64)
                .and_then(side_of_team),
        ) {
            cell_side.insert(id, side);
        }
    }

    // 행동 — 완료된 밴, 지금 진행 중인 행동
    let actions = session
        .get("actions")
        .and_then(Value::as_array)
        .map(|groups| {
            groups
                .iter()
                .filter_map(Value::as_array)
                .flatten()
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let mut blue_bans = Vec::new();
    let mut red_bans = Vec::new();
    let mut acting: Option<(i64, ActionType)> = None;
    for action in &actions {
        let actor = action
            .get("actorCellId")
            .and_then(Value::as_i64)
            .unwrap_or(-1);
        let kind = match action.get("type").and_then(Value::as_str) {
            Some("ban") => ActionType::Ban,
            Some("pick") => ActionType::Pick,
            _ => continue,
        };
        let completed = action
            .get("completed")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let in_progress = action
            .get("isInProgress")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if kind == ActionType::Ban && completed {
            match cell_side.get(&actor) {
                Some(Side::Blue) => blue_bans.push(non_zero(action.get("championId"))),
                Some(Side::Red) => red_bans.push(non_zero(action.get("championId"))),
                None => {}
            }
        }
        if in_progress && !completed && acting.is_none() {
            acting = Some((actor, kind));
        }
    }

    let player = |cell: &Value| {
        let cell_id = cell.get("cellId").and_then(Value::as_i64).unwrap_or(-1);
        // 클라이언트가 이름을 보여 주는 칸만 계정 정보를 낸다(랭크 밴픽의 가려진 이름 보호).
        // 값이 없거나 VISIBLE 이 아니면 전부 뺀다 — 모르면 숨기는 쪽으로.
        let visible = cell.get("nameVisibilityType").and_then(Value::as_str) == Some("VISIBLE");
        let identity = |key: &str| {
            if visible {
                non_empty(cell.get(key))
            } else {
                None
            }
        };
        LiveDraftPlayer {
            cell_id,
            puuid: identity("puuid"),
            game_name: identity("gameName"),
            tag_line: identity("tagLine"),
            position: non_empty(cell.get("assignedPosition")),
            champion_id: non_zero(cell.get("championId")),
            intent_id: non_zero(cell.get("championPickIntent")),
            is_acting: acting.is_some_and(|(actor, _)| actor == cell_id),
        }
    };
    let side_players = |side: Side| {
        let mut players: Vec<LiveDraftPlayer> = cells
            .iter()
            .filter(|c| c.get("team").and_then(Value::as_i64).and_then(side_of_team) == Some(side))
            .map(|c| player(c))
            .collect();
        players.sort_by_key(|p| p.cell_id);
        players
    };
    let pad = |mut bans: Vec<Option<u32>>| {
        bans.truncate(BAN_SLOTS);
        bans.resize(BAN_SLOTS, None);
        bans
    };

    let timer = session.get("timer");
    let phase = match timer.and_then(|t| t.get("phase")).and_then(Value::as_str) {
        Some("PLANNING") => DraftPhase::Planning,
        Some("FINALIZATION") => DraftPhase::Finalization,
        _ => DraftPhase::BanPick,
    };

    Some(LiveDraftState {
        phase,
        time_left_ms: timer
            .and_then(|t| t.get("adjustedTimeLeftInPhase"))
            .and_then(Value::as_i64)
            .unwrap_or(0),
        sent_at: now_ms,
        acting_side: acting.and_then(|(actor, _)| cell_side.get(&actor).copied()),
        acting_type: acting.map(|(_, kind)| kind),
        blue: LiveDraftSide {
            bans: pad(blue_bans),
            players: side_players(Side::Blue),
        },
        red: LiveDraftSide {
            bans: pad(red_bans),
            players: side_players(Side::Red),
        },
    })
}
