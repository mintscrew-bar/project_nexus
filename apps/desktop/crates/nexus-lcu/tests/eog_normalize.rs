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
fn normalizes_extra_stats() {
    let r = normalize_eog(&fixture()).unwrap();
    let p = &r.teams[0].players[0];
    assert_eq!(p.champion_level, Some(16));
    // 챔피언 번호 — 이름이 없거나 한글 표시 이름이어도 아이콘을 찾게
    assert_eq!(p.champion_id, Some(266));
    assert_eq!(r.teams[0].players[1].champion_id, None);
    assert_eq!(p.spells, vec![4, 12]);
    assert_eq!(p.position.as_deref(), Some("TOP"));
    assert_eq!(p.damage_taken, Some(21000));
    assert_eq!(p.vision_score, Some(25));
    assert_eq!(p.wards_placed, Some(9));
    assert_eq!(p.wards_killed, Some(3));
    assert_eq!(p.largest_multi_kill, Some(2));
    assert_eq!(p.items, vec![3071, 3047, 0, 0, 0, 0, 3364]);
    // 결과창에 없는 값은 0 이 아니라 없음 — 화면이 엉터리 0 을 찍지 않게
    let q = &r.teams[0].players[1];
    assert_eq!(q.champion_level, None);
    assert_eq!(q.vision_score, None);
    assert!(q.spells.is_empty());
    assert_eq!(q.position, None, "NONE 은 라인 없음");
    let v = serde_json::to_value(&r).unwrap();
    assert_eq!(v["teams"][0]["players"][0]["championLevel"], 16);
    assert_eq!(v["teams"][0]["players"][0]["damageTaken"], 21000);
    assert!(v["teams"][0]["players"][1]["visionScore"].is_null());
}

#[test]
fn carries_all_numeric_stats() {
    let r = normalize_eog(&fixture()).unwrap();
    let st = &r.teams[0].players[0].stats;
    // 롤 결과창 통계 탭 값 — 키 이름을 짐작해 고르지 않고 숫자 기록은 통째로
    assert_eq!(st.get("PHYSICAL_DAMAGE_DEALT_TO_CHAMPIONS"), Some(&6873));
    assert_eq!(st.get("TIME_CCING_OTHERS"), Some(&67));
    assert_eq!(st.get("CHAMPIONS_KILLED"), Some(&5));
    // 룬 번호(PERK*)는 기록이 아니다, 음수·소수·글자는 뺀다
    assert!(!st.contains_key("PERK0"));
    assert!(!st.contains_key("TEAM_OBJECTIVE"));
    assert!(!st.contains_key("FLOAT_STAT"));
    assert!(!st.contains_key("NAME"));
    assert_eq!(st.get("WAS_AFK"), Some(&0));
    let v = serde_json::to_value(&r).unwrap();
    assert_eq!(
        v["teams"][0]["players"][0]["stats"]["TIME_CCING_OTHERS"],
        67
    );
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
