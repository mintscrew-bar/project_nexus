//! 결과창(게임 종료) 정규화 테스트 — 고정 데이터는 공개 형식으로 손으로 만든 것.
use nexus_lcu::*;

fn fixture() -> serde_json::Value {
    let path = format!(
        "{}/tests/fixtures/eog_custom.json",
        env!("CARGO_MANIFEST_DIR")
    );
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

#[test]
fn normalizes_custom_eog() {
    let r = normalize_eog(&fixture()).unwrap();
    assert_eq!(r.game_id, 7123456789);
    assert_eq!(r.game_length_seconds, 1436);
    assert_eq!(r.teams.len(), 2);
    assert!(r.teams[0].is_winning && !r.teams[1].is_winning);
    let p = &r.teams[0].players[0];
    assert_eq!(p.champion_name, "Aatrox");
    assert_eq!((p.kills, p.deaths, p.assists), (5, 2, 7));
    assert_eq!(p.cs, 192);
    assert_eq!(p.damage_to_champions, 15000);
    assert_eq!(p.puuid.as_deref(), Some("puuid-0"));
    assert_eq!(p.game_name.as_deref(), Some("하늘바람"));
    let v = serde_json::to_value(&r).unwrap();
    assert_eq!(v["teams"][0]["isWinning"], true);
    assert_eq!(v["teams"][1]["players"][2]["damageToChampions"], 22000);
}

#[test]
fn normalizes_only_custom_eog() {
    let mut ranked = fixture();
    ranked["gameType"] = "MATCHED_GAME".into();
    ranked["queueType"] = "RANKED_SOLO_5x5".into();
    ranked["isRanked"] = true.into();
    assert!(normalize_eog(&ranked).is_none());
    // 사설방 표시가 아예 없으면 보내지 않는 쪽으로
    let mut unknown = fixture();
    unknown.as_object_mut().unwrap().remove("gameType");
    assert!(normalize_eog(&unknown).is_none());
}

#[test]
fn subscribes_four_events() {
    let msgs = subscribe_messages();
    assert_eq!(msgs.len(), 4);
    assert!(msgs
        .iter()
        .any(|m| m.contains("lol-end-of-game_v1_eog-stats-block")));
}

#[test]
fn eog_stored_only_in_custom() {
    let msg = format!(
        r#"[8,"OnJsonApiEvent_lol-end-of-game_v1_eog-stats-block",{{"data":{},"eventType":"Create","uri":"/lol-end-of-game/v1/eog-stats-block"}}]"#,
        fixture()
    );
    let event = parse_wamp_message(&msg).unwrap();
    let mut s = LcuState::default();
    assert!(s.apply(event, 0));
    assert_eq!(s.eog.as_ref().unwrap().game_id, 7123456789);

    let mut ranked = fixture();
    ranked["gameType"] = "MATCHED_GAME".into();
    let mut r = LcuState::default();
    r.apply(WampEvent::EndOfGame(Some(ranked)), 0);
    assert!(r.eog.is_none());
}
