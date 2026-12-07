//! 게임 종료 결과창(`/lol-end-of-game/v1/eog-stats-block`) → 넥서스 형식.
//! 방송 오버레이가 Riot 기록을 기다리지 않고 MVP·스코어보드를 바로 재생하는 데 쓴다(임시 결과).
//! 사설방 게임만 — 결과창 자체의 사설방 표시를 본다(게임 중에는 로비 정보가 없을 수 있어서).

use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EogPlayer {
    pub puuid: Option<String>,
    pub game_name: Option<String>,
    pub tag_line: Option<String>,
    pub champion_name: String,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub damage_to_champions: u64,
    pub gold_earned: u32,
    /// 미니언 + 정글 몬스터
    pub cs: u32,
    pub items: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EogTeam {
    pub is_winning: bool,
    pub players: Vec<EogPlayer>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EogResult {
    pub game_id: i64,
    pub game_length_seconds: u32,
    pub teams: Vec<EogTeam>,
}

fn stat(stats: Option<&Value>, key: &str) -> u64 {
    stats
        .and_then(|s| s.get(key))
        .and_then(Value::as_u64)
        .unwrap_or(0)
}

fn text(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// 사설방인지 — 결과창의 `gameType == "CUSTOM_GAME"` 또는 `isCustomGame == true`.
/// 둘 다 없으면 사설방이 아닌 것으로 본다(모르면 보내지 않는다).
fn is_custom(block: &Value) -> bool {
    block.get("gameType").and_then(Value::as_str) == Some("CUSTOM_GAME")
        || block.get("isCustomGame").and_then(Value::as_bool) == Some(true)
}

pub fn normalize_eog(block: &Value) -> Option<EogResult> {
    if !is_custom(block) {
        return None;
    }
    let teams = block
        .get("teams")?
        .as_array()?
        .iter()
        .map(|team| EogTeam {
            is_winning: team
                .get("isWinningTeam")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            players: team
                .get("players")
                .and_then(Value::as_array)
                .map(|players| {
                    players
                        .iter()
                        .map(|p| {
                            let stats = p.get("stats");
                            let n = |key| u32::try_from(stat(stats, key)).unwrap_or(u32::MAX);
                            EogPlayer {
                                puuid: text(p.get("puuid")),
                                game_name: text(p.get("riotIdGameName")),
                                tag_line: text(p.get("riotIdTagLine")),
                                champion_name: text(p.get("championName")).unwrap_or_default(),
                                kills: n("CHAMPIONS_KILLED"),
                                deaths: n("NUM_DEATHS"),
                                assists: n("ASSISTS"),
                                damage_to_champions: stat(stats, "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS"),
                                gold_earned: n("GOLD_EARNED"),
                                cs: n("MINIONS_KILLED").saturating_add(n("NEUTRAL_MINIONS_KILLED")),
                                items: p
                                    .get("items")
                                    .and_then(Value::as_array)
                                    .map(|items| {
                                        items
                                            .iter()
                                            .filter_map(Value::as_u64)
                                            .filter_map(|i| u32::try_from(i).ok())
                                            .collect()
                                    })
                                    .unwrap_or_default(),
                            }
                        })
                        .collect()
                })
                .unwrap_or_default(),
        })
        .collect::<Vec<_>>();
    if teams.len() != 2 {
        return None;
    }
    Some(EogResult {
        game_id: block.get("gameId")?.as_i64()?,
        game_length_seconds: u32::try_from(stat(Some(block), "gameLength")).unwrap_or(0),
        teams,
    })
}
