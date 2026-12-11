//! 롤 게임 실시간 데이터(liveclientdata/allgamedata) 정리 — 방송 경기 중 오버레이용.
//! 고정 데이터는 공개된 형식으로 손으로 만든 것 — 기록 모드 실측 파일이 오면 교체한다.
use nexus_lcu::*;

fn fixture(name: &str) -> serde_json::Value {
    let path = format!("{}/tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

#[test]
fn spectator_is_detected_from_active_player_error() {
    let g = normalize_live(&fixture("live_spectator.json"), 0).unwrap();
    assert!(g.spectating);
    let p = normalize_live(&fixture("live_player.json"), 0).unwrap();
    assert!(!p.spectating);
}

#[test]
fn splits_teams_and_reads_players() {
    let g = normalize_live(&fixture("live_spectator.json"), 42).unwrap();
    assert_eq!(g.sent_at, 42);
    assert_eq!(g.game_time, 1297.5);
    assert_eq!((g.blue.players.len(), g.red.players.len()), (5, 5));
    let top = &g.blue.players[0];
    assert_eq!(top.champion, "Aatrox");
    assert_eq!(top.game_name.as_deref(), Some("하루"));
    assert_eq!(top.tag_line.as_deref(), Some("KR1"));
    assert_eq!(top.position.as_deref(), Some("TOP"));
    assert_eq!(
        (top.level, top.kills, top.deaths, top.assists, top.cs),
        (11, 3, 1, 4, 186)
    );
    assert_eq!(
        top.spells,
        vec!["SummonerFlash".to_string(), "SummonerTeleport".to_string()]
    );
    // 칸 번호대로 7칸(빈 칸 0) — 6번은 장신구
    assert_eq!(top.items, vec![3071, 3047, 0, 0, 0, 0, 3340]);
    // 표시 이름이 아니라 아이콘 이름(MonkeyKing)
    assert_eq!(g.red.players[1].champion, "MonkeyKing");
}

#[test]
fn team_kills_are_player_kill_sums() {
    let g = normalize_live(&fixture("live_spectator.json"), 0).unwrap();
    assert_eq!((g.blue.kills, g.red.kills), (15, 7));
}

#[test]
fn dead_players_carry_respawn_seconds() {
    let g = normalize_live(&fixture("live_spectator.json"), 0).unwrap();
    let darius = &g.red.players[0];
    assert!(darius.is_dead);
    assert_eq!(darius.respawn_timer, 12.4);
    assert!(!g.blue.players[0].is_dead);
}

#[test]
fn objectives_go_to_the_killers_team() {
    let g = normalize_live(&fixture("live_spectator.json"), 0).unwrap();
    assert_eq!(g.blue.dragons, vec!["Fire".to_string()]);
    assert_eq!(g.red.dragons, vec!["Water".to_string()]);
    assert_eq!((g.blue.barons, g.red.barons), (1, 0));
    assert_eq!((g.blue.heralds, g.red.heralds), (0, 1));
    // 포탑은 부서진 포탑 주인의 반대 팀 몫 — 미니언이 부숴도 센다
    assert_eq!((g.blue.towers, g.red.towers), (1, 1));
}

#[test]
fn baron_buff_runs_three_minutes_from_the_kill() {
    let g = normalize_live(&fixture("live_spectator.json"), 0).unwrap();
    assert_eq!(g.buffs.len(), 1);
    let b = &g.buffs[0];
    assert_eq!((b.kind.as_str(), b.side), ("baron", Side::Blue));
    assert_eq!((b.started_at, b.ends_at), (1250.0, 1430.0));
}

#[test]
fn expired_buffs_are_dropped() {
    let mut raw = fixture("live_spectator.json");
    raw["gameData"]["gameTime"] = serde_json::json!(1500.0);
    let g = normalize_live(&raw, 0).unwrap();
    assert!(g.buffs.is_empty());
}

#[test]
fn missing_players_means_no_game() {
    assert!(normalize_live(&serde_json::json!({ "gameData": { "gameTime": 3.0 } }), 0).is_none());
    assert!(normalize_live(&serde_json::json!({}), 0).is_none());
}

#[test]
fn serializes_camel_case_for_the_server() {
    let g = normalize_live(&fixture("live_spectator.json"), 0).unwrap();
    let v = serde_json::to_value(&g).unwrap();
    assert!(v.get("gameTime").is_some());
    assert!(v["blue"]["players"][0].get("respawnTimer").is_some());
    assert_eq!(v["buffs"][0]["side"], "blue");
}
