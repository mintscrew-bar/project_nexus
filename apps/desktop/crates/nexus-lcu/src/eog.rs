//! 게임 종료 결과창(`/lol-end-of-game/v1/eog-stats-block`) → 넥서스 형식.
//! 방송 오버레이가 Riot 기록을 기다리지 않고 MVP·스코어보드를 바로 재생하는 데 쓴다(임시 결과).
//! 사설방 게임만 — 결과창 자체의 사설방 표시를 본다(게임 중에는 로비 정보가 없을 수 있어서).

use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EogPlayer {
    pub puuid: Option<String>,
    pub game_name: Option<String>,
    pub tag_line: Option<String>,
    pub champion_name: String,
    /// 챔피언 번호 — 예전 결과창엔 이름이 없고, 이름이 한글 표시 이름일 수도 있어 서버가 번호로 아이콘 이름을 찾는다
    pub champion_id: Option<u32>,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub damage_to_champions: u64,
    pub gold_earned: u32,
    /// 미니언 + 정글 몬스터
    pub cs: u32,
    pub items: Vec<u32>,
    // ── 결과창에 있으면 싣는 값(없으면 None — 화면이 엉터리 0 을 찍지 않게) ──
    /// 챔피언 레벨
    pub champion_level: Option<u32>,
    /// 소환사 주문 두 개(번호)
    pub spells: Vec<u32>,
    /// 라인(TOP·JUNGLE·MIDDLE·BOTTOM·UTILITY) — 사설방은 비어 있을 수 있다
    pub position: Option<String>,
    pub damage_taken: Option<u64>,
    pub vision_score: Option<u32>,
    pub wards_placed: Option<u32>,
    pub wards_killed: Option<u32>,
    /// 최대 연속 처치(2=더블 … 5=펜타)
    pub largest_multi_kill: Option<u32>,
    /// 결과창 「통계」 탭의 숫자 기록 전부(대문자 키 → 값). 키 이름을 짐작해 고르지 않고 통째로 싣는다.
    /// 룬 번호(PERK*)·음수·소수·글자는 뺀다.
    pub stats: BTreeMap<String, u64>,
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

/// 통계 탭에 쓸 숫자 기록 — 대문자 키·0 이상 정수만, 룬 번호 제외, 많아도 200개까지
fn numeric_stats(stats: Option<&Value>) -> BTreeMap<String, u64> {
    stats
        .and_then(Value::as_object)
        .map(|m| {
            m.iter()
                .filter(|(k, _)| {
                    !k.starts_with("PERK")
                        && k.len() <= 64
                        && k.chars()
                            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
                })
                .filter_map(|(k, v)| v.as_u64().map(|n| (k.clone(), n)))
                .take(200)
                .collect()
        })
        .unwrap_or_default()
}

/// 결과창에 그 값이 있을 때만
fn opt_stat(stats: Option<&Value>, key: &str) -> Option<u64> {
    stats.and_then(|s| s.get(key)).and_then(Value::as_u64)
}

/// 라인 — 감지 라인 우선, 없으면 고른 라인. 빈 값·NONE·INVALID 는 없음
fn position(p: &Value) -> Option<String> {
    ["detectedTeamPosition", "selectedPosition"]
        .iter()
        .filter_map(|k| text(p.get(*k)))
        .find(|s| !matches!(s.as_str(), "NONE" | "INVALID"))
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
                                champion_id: p
                                    .get("championId")
                                    .and_then(Value::as_u64)
                                    .and_then(|v| u32::try_from(v).ok())
                                    .filter(|v| *v > 0),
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
                                champion_level: opt_stat(stats, "LEVEL")
                                    .and_then(|v| u32::try_from(v).ok()),
                                spells: ["spell1Id", "spell2Id"]
                                    .iter()
                                    .filter_map(|k| p.get(*k).and_then(Value::as_u64))
                                    .filter_map(|v| u32::try_from(v).ok())
                                    .filter(|v| *v > 0)
                                    .collect(),
                                position: position(p),
                                damage_taken: opt_stat(stats, "TOTAL_DAMAGE_TAKEN"),
                                vision_score: opt_stat(stats, "VISION_SCORE")
                                    .and_then(|v| u32::try_from(v).ok()),
                                wards_placed: opt_stat(stats, "WARD_PLACED")
                                    .and_then(|v| u32::try_from(v).ok()),
                                wards_killed: opt_stat(stats, "WARD_KILLED")
                                    .and_then(|v| u32::try_from(v).ok()),
                                largest_multi_kill: opt_stat(stats, "LARGEST_MULTI_KILL")
                                    .and_then(|v| u32::try_from(v).ok()),
                                stats: numeric_stats(stats),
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
