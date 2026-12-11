//! 롤 게임 실시간 데이터(`https://127.0.0.1:2999/liveclientdata/allgamedata`) → 넥서스 경기 중 형식.
//! 방송 경기 중 오버레이용 — docs/features/2026-12-08-live-match-official-record-design.md 「실시간 경기 오버레이」.
//!
//! 공개 API 만 읽는다(메모리 읽기 없음). 형식이 패치로 바뀔 수 있어 빠진 값은 0·빈 값으로 두고
//! 선수 목록이 없을 때만 「게임 없음」(None)으로 본다.

use crate::draft::Side;
use serde::Serialize;
use serde_json::Value;

/// 바론 버프 시간(초)
const BARON_BUFF_SEC: f64 = 180.0;
/// 장로 드래곤 버프 시간(초)
const ELDER_BUFF_SEC: f64 = 150.0;
/// 아이템 칸 — 0~5 아이템, 6 장신구
const ITEM_SLOTS: usize = 7;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LivePlayer {
    pub game_name: Option<String>,
    pub tag_line: Option<String>,
    /// 챔피언 아이콘 이름(Data Dragon id, 예: MonkeyKing)
    pub champion: String,
    /// TOP·JUNGLE·MIDDLE·BOTTOM·UTILITY — 사설방은 비어 있을 수 있다
    pub position: Option<String>,
    pub level: u32,
    pub kills: u32,
    pub deaths: u32,
    pub assists: u32,
    pub cs: u32,
    /// 칸 번호대로 7칸, 빈 칸 0
    pub items: Vec<u32>,
    /// 소환사 주문 아이콘 이름(예: SummonerFlash)
    pub spells: Vec<String>,
    pub is_dead: bool,
    /// 부활까지 남은 초
    pub respawn_timer: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveTeam {
    pub kills: u32,
    pub towers: u32,
    /// 잡은 드래곤 종류 순서대로(Fire·Water·Earth·Air·Hextech·Chemtech·Elder)
    pub dragons: Vec<String>,
    pub barons: u32,
    pub heralds: u32,
    pub players: Vec<LivePlayer>,
}

/// 진행 중인 버프(바론·장로)
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveBuff {
    /// "baron" | "elder"
    pub kind: String,
    pub side: Side,
    /// 게임 시각(초)
    pub started_at: f64,
    pub ends_at: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveGameState {
    /// 게임 시각(초)
    pub game_time: f64,
    /// 관전 중인지 — 플레이 중이면 앱이 보내지 않는다(방송인이 직접 뛸 땐 숨김)
    pub spectating: bool,
    /// 정리한 시각(epoch ms)
    pub sent_at: i64,
    pub blue: LiveTeam,
    pub red: LiveTeam,
    pub buffs: Vec<LiveBuff>,
}

fn text(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn uint(v: Option<&Value>) -> u32 {
    v.and_then(Value::as_f64)
        .filter(|n| *n >= 0.0)
        .map(|n| n as u32)
        .unwrap_or(0)
}

fn side_of(team: Option<&str>) -> Option<Side> {
    match team {
        Some("ORDER") => Some(Side::Blue),
        Some("CHAOS") => Some(Side::Red),
        _ => None,
    }
}

/// "game_character_displayname_MonkeyKing" → "MonkeyKing" (없으면 표시 이름)
fn champion_key(p: &Value) -> String {
    text(p.get("rawChampionName"))
        .and_then(|raw| {
            raw.strip_prefix("game_character_displayname_")
                .map(str::to_string)
        })
        .or_else(|| text(p.get("championName")))
        .unwrap_or_default()
}

/// "GeneratedTip_SummonerSpell_SummonerFlash_DisplayName" → "SummonerFlash"
fn spell_key(spell: Option<&Value>) -> Option<String> {
    let raw = text(spell?.get("rawDisplayName"))?;
    let key = raw
        .strip_prefix("GeneratedTip_SummonerSpell_")?
        .strip_suffix("_DisplayName")?;
    Some(key.to_string())
}

fn player(p: &Value) -> LivePlayer {
    // 롤 아이디 — 새 칸(riotIdGameName·riotIdTagLine), 없으면 "이름#태그"를 나눈다
    let riot_id = text(p.get("riotId")).or_else(|| text(p.get("summonerName")));
    let (split_name, split_tag) = match riot_id.as_deref().and_then(|id| id.split_once('#')) {
        Some((name, tag)) => (Some(name.to_string()), Some(tag.to_string())),
        None => (riot_id.clone(), None),
    };
    let mut items = vec![0u32; ITEM_SLOTS];
    for item in p
        .get("items")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let slot = uint(item.get("slot")) as usize;
        if slot < ITEM_SLOTS {
            items[slot] = uint(item.get("itemID"));
        }
    }
    let spells = p.get("summonerSpells");
    let scores = p.get("scores");
    let score = |key: &str| uint(scores.and_then(|s| s.get(key)));
    LivePlayer {
        game_name: text(p.get("riotIdGameName")).or(split_name),
        tag_line: text(p.get("riotIdTagLine")).or(split_tag),
        champion: champion_key(p),
        position: text(p.get("position")),
        level: uint(p.get("level")),
        kills: score("kills"),
        deaths: score("deaths"),
        assists: score("assists"),
        cs: score("creepScore"),
        items,
        spells: [
            spell_key(spells.and_then(|s| s.get("summonerSpellOne"))),
            spell_key(spells.and_then(|s| s.get("summonerSpellTwo"))),
        ]
        .into_iter()
        .flatten()
        .collect(),
        is_dead: p.get("isDead").and_then(Value::as_bool).unwrap_or(false),
        respawn_timer: p
            .get("respawnTimer")
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
            .max(0.0),
    }
}

fn empty_team() -> LiveTeam {
    LiveTeam {
        kills: 0,
        towers: 0,
        dragons: vec![],
        barons: 0,
        heralds: 0,
        players: vec![],
    }
}

/// allgamedata → 경기 중 형식. 선수 목록이 없으면(게임 전·로딩) None
pub fn normalize_live(data: &Value, now_ms: i64) -> Option<LiveGameState> {
    let all = data.get("allPlayers").and_then(Value::as_array)?;
    if all.is_empty() {
        return None;
    }
    let game_time = data
        .get("gameData")
        .and_then(|g| g.get("gameTime"))
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    // 관전 중엔 activePlayer 가 비었거나 「관전 모드는 지원하지 않음」 오류만 온다
    let active = data.get("activePlayer");
    let spectating = match active {
        Some(a) => a.get("error").is_some() || a.get("championStats").is_none(),
        None => true,
    };

    let mut blue = empty_team();
    let mut red = empty_team();
    // 처치자 이름 → 진영(이벤트 KillerName 은 롤 이름·이름#태그·옛 소환사 이름 중 하나로 온다)
    let mut side_by_name: Vec<(String, Side)> = vec![];
    for p in all {
        let Some(side) = side_of(p.get("team").and_then(Value::as_str)) else {
            continue;
        };
        for key in ["riotIdGameName", "riotId", "summonerName"] {
            if let Some(name) = text(p.get(key)) {
                side_by_name.push((name, side));
            }
        }
        let team = if side == Side::Blue {
            &mut blue
        } else {
            &mut red
        };
        let pl = player(p);
        team.kills += pl.kills;
        team.players.push(pl);
    }
    let killer_side = |e: &Value| {
        let name = e.get("KillerName").and_then(Value::as_str)?;
        side_by_name
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, s)| *s)
    };

    let mut buffs: Vec<LiveBuff> = vec![];
    let events = data
        .get("events")
        .and_then(|e| e.get("Events"))
        .and_then(Value::as_array);
    for e in events.into_iter().flatten() {
        let at = e.get("EventTime").and_then(Value::as_f64).unwrap_or(0.0);
        let team_of = |side: Side| if side == Side::Blue { 0 } else { 1 };
        match e.get("EventName").and_then(Value::as_str) {
            Some("DragonKill") => {
                let Some(side) = killer_side(e) else { continue };
                let kind = text(e.get("DragonType")).unwrap_or_else(|| "Fire".into());
                if kind == "Elder" {
                    buffs.push(LiveBuff {
                        kind: "elder".into(),
                        side,
                        started_at: at,
                        ends_at: at + ELDER_BUFF_SEC,
                    });
                }
                [&mut blue, &mut red][team_of(side)].dragons.push(kind);
            }
            Some("BaronKill") => {
                let Some(side) = killer_side(e) else { continue };
                [&mut blue, &mut red][team_of(side)].barons += 1;
                buffs.push(LiveBuff {
                    kind: "baron".into(),
                    side,
                    started_at: at,
                    ends_at: at + BARON_BUFF_SEC,
                });
            }
            Some("HeraldKill") => {
                let Some(side) = killer_side(e) else { continue };
                [&mut blue, &mut red][team_of(side)].heralds += 1;
            }
            Some("TurretKilled") => {
                // Turret_T1_* 은 블루(ORDER) 포탑 — 부순 건 반대 팀(미니언이 부숴도 센다)
                let turret = e.get("TurretKilled").and_then(Value::as_str).unwrap_or("");
                if turret.starts_with("Turret_T1") {
                    red.towers += 1;
                } else if turret.starts_with("Turret_T2") {
                    blue.towers += 1;
                }
            }
            _ => {}
        }
    }
    // 끝난 버프는 뺀다(같은 팀이 다시 잡으면 새 버프가 이어서 들어온다)
    buffs.retain(|b| b.ends_at > game_time);

    Some(LiveGameState {
        game_time,
        spectating,
        sent_at: now_ms,
        blue,
        red,
        buffs,
    })
}
