//! nexus-lcu 정규화·해석 테스트. 고정 데이터는 공개된 LCU 세션 형식으로 손으로 만든 것 —
//! 기록 모드로 받은 실측 파일이 오면 교체한다.
use nexus_lcu::*;
use std::cell::RefCell;

fn fixture(name: &str) -> serde_json::Value {
    let path = format!("{}/tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

#[test]
fn parses_cmdline_with_quotes() {
    let cmd = r#""C:/Riot Games/League of Legends/LeagueClientUx.exe" "--riotclient-auth-token=x" "--app-port=51234" "--remoting-auth-token=abc_DEF-1" "--locale=ko_KR""#;
    let c = parse_cmdline(cmd).unwrap();
    assert_eq!(c.port, 51234);
    assert_eq!(c.password, "abc_DEF-1");
    assert!(parse_cmdline(r#""C:/x/LeagueClientUx.exe" "--locale=ko_KR""#).is_none());
}

#[test]
fn parses_lockfile() {
    let c = parse_lockfile("LeagueClient:1234:51234:pw:https").unwrap();
    assert_eq!((c.port, c.password.as_str()), (51234, "pw"));
    assert!(parse_lockfile("LeagueClient:1234").is_none());
    assert!(parse_lockfile("LeagueClient:1234:notaport:pw:https").is_none());
}

#[test]
fn normalizes_mid_pick() {
    let d = normalize_session(&fixture("champ_select_mid_pick.json"), 42).unwrap();
    assert_eq!(
        d.blue.bans,
        vec![Some(777), Some(429), Some(68), None, None]
    );
    assert_eq!(d.red.bans, vec![Some(42), Some(110), Some(526), None, None]);
    assert_eq!(d.blue.players.len(), 5);
    assert_eq!(d.blue.players[0].champion_id, Some(266));
    assert_eq!(d.blue.players[3].champion_id, None);
    let azir = &d.red.players[2];
    assert_eq!(azir.champion_id, None);
    assert_eq!(azir.intent_id, Some(268));
    assert!(azir.is_acting);
    assert!(!d.red.players[0].is_acting);
    assert_eq!(d.acting_side, Some(Side::Red));
    assert_eq!(d.acting_type, Some(ActionType::Pick));
    assert_eq!(d.phase, DraftPhase::BanPick);
    assert_eq!(d.time_left_ms, 18000);
    assert_eq!(d.sent_at, 42);
    assert_eq!(d.red.players[2].game_name.as_deref(), Some("달무리"));
}

#[test]
fn normalizes_spectator_by_team_field() {
    let d = normalize_session(&fixture("champ_select_spectator.json"), 0).unwrap();
    assert_eq!(d.blue.players.len(), 5);
    assert_eq!(d.red.players.len(), 5);
    assert!(d.blue.players.iter().all(|p| p.cell_id < 5));
    assert_eq!(d.blue.bans[0], Some(777));
}

#[test]
fn serializes_like_the_ts_type() {
    let d = normalize_session(&fixture("champ_select_mid_pick.json"), 1).unwrap();
    let v = serde_json::to_value(&d).unwrap();
    assert_eq!(v["phase"], "BAN_PICK");
    assert_eq!(v["actingSide"], "red");
    assert_eq!(v["actingType"], "pick");
    assert_eq!(v["timeLeftMs"], 18000);
    assert_eq!(v["red"]["players"][2]["intentId"], 268);
    assert_eq!(v["red"]["players"][2]["isActing"], true);
}

#[test]
fn delete_event_clears_session() {
    let msg = r#"[8,"OnJsonApiEvent_lol-champ-select_v1_session",{"data":null,"eventType":"Delete","uri":"/lol-champ-select/v1/session"}]"#;
    match parse_wamp_message(msg) {
        Some(WampEvent::ChampSelectSession(None)) => {}
        other => panic!("{other:?}"),
    }
    let phase = r#"[8,"OnJsonApiEvent_lol-gameflow_v1_gameflow-phase",{"data":"ChampSelect","eventType":"Update","uri":"/lol-gameflow/v1/gameflow-phase"}]"#;
    match parse_wamp_message(phase) {
        Some(WampEvent::GameflowPhase(p)) => assert_eq!(p, "ChampSelect"),
        other => panic!("{other:?}"),
    }
    assert!(parse_wamp_message("[0,\"welcome\"]").is_none());
    assert!(parse_wamp_message("not json").is_none());
}

/// 롤 클라이언트는 같은 구독 이름으로 하위 주소 소식(멤버·봇 목록·남은 시간 등)도 보낸다.
/// 그걸 로비·밴픽 전체로 읽으면 사설방 표시가 꺼졌다 켜졌다 해 밴픽이 몇 번밖에 안 나갔다(12-12 실측).
#[test]
fn sub_path_events_are_ignored() {
    let sub_lobby = r#"[8,"OnJsonApiEvent_lol-lobby_v2_lobby",{"data":[{"summonerId":1}],"eventType":"Update","uri":"/lol-lobby/v2/lobby/members"}]"#;
    assert_eq!(parse_wamp_message(sub_lobby), None);
    let sub_session = r#"[8,"OnJsonApiEvent_lol-champ-select_v1_session",{"data":{"x":1},"eventType":"Update","uri":"/lol-champ-select/v1/session/timer"}]"#;
    assert_eq!(parse_wamp_message(sub_session), None);
    // 제 주소면 그대로
    let lobby = r#"[8,"OnJsonApiEvent_lol-lobby_v2_lobby",{"data":{"gameConfig":{"isCustom":true}},"eventType":"Update","uri":"/lol-lobby/v2/lobby"}]"#;
    assert!(matches!(
        parse_wamp_message(lobby),
        Some(WampEvent::Lobby(Some(_)))
    ));

    // 하위 소식이 섞여 와도 사설방 표시가 유지된다
    let mut s = LcuState::default();
    for text in [lobby, sub_lobby, lobby, sub_lobby] {
        if let Some(e) = parse_wamp_message(text) {
            s.apply(e, 0);
        }
    }
    assert!(s.is_custom);
}

#[test]
fn subscribes_all_events() {
    let msgs = subscribe_messages();
    assert_eq!(msgs.len(), 5);
    assert!(msgs
        .iter()
        .any(|m| m.contains("OnJsonApiEvent_lol-gameflow_v1_session")));
    assert!(msgs.iter().all(|m| m.starts_with("[5,\"OnJsonApiEvent_")));
}

#[test]
fn gameflow_transitions() {
    let session = fixture("champ_select_mid_pick.json");
    let mut s = LcuState::default();
    assert_eq!(s.connection, LcuConnection::Searching);
    assert!(s.apply(WampEvent::ChampSelectSession(Some(session.clone())), 1));
    assert!(s.apply(WampEvent::GameflowPhase("GameStart".into()), 2));
    assert_eq!(s.draft.as_ref().unwrap().phase, DraftPhase::GameStarting);
    // 게임이 시작되면 세션이 지워져도 최종 밴픽은 남긴다
    s.apply(WampEvent::ChampSelectSession(None), 3);
    assert_eq!(s.draft.as_ref().unwrap().phase, DraftPhase::GameStarting);

    let mut dodge = LcuState::default();
    dodge.apply(WampEvent::ChampSelectSession(Some(session)), 1);
    dodge.apply(WampEvent::GameflowPhase("Lobby".into()), 2);
    assert_eq!(dodge.draft.as_ref().unwrap().phase, DraftPhase::Ended);
    assert_eq!(dodge.phase.as_deref(), Some("Lobby"));
}

#[test]
fn lobby_marks_custom() {
    let mut s = LcuState::default();
    let lobby = serde_json::json!({"gameConfig": {"isCustom": true}});
    assert!(s.apply(WampEvent::Lobby(Some(lobby)), 0));
    assert!(s.is_custom);
    // 다른 로비(랭크 등)를 만들면 사설방 아님
    s.apply(
        WampEvent::Lobby(Some(serde_json::json!({"gameConfig": {"isCustom": false}}))),
        0,
    );
    assert!(!s.is_custom);
}

/// 12-12 실기: 사설방 챔피언 선택이 시작되면 롤이 로비를 지운다(Delete). 그때 사설방 표시를 끄면
/// 밴픽·경기 중 데이터를 하나도 안 보냈다. 로비가 지워져도 그 판이 끝날 때까지 유지한다.
#[test]
fn custom_survives_lobby_delete_until_client_home() {
    let mut s = LcuState::default();
    s.apply(
        WampEvent::Lobby(Some(serde_json::json!({"gameConfig": {"isCustom": true}}))),
        0,
    );
    s.apply(WampEvent::GameflowPhase("ChampSelect".into()), 0);
    s.apply(WampEvent::Lobby(None), 0);
    assert!(s.is_custom, "챔피언 선택 중 로비 삭제로 꺼지면 안 된다");
    s.apply(
        WampEvent::ChampSelectSession(Some(fixture("champ_select_mid_pick.json"))),
        1,
    );
    assert!(s.draft.as_ref().unwrap().red.players[2].game_name.is_some());
    s.apply(WampEvent::GameflowPhase("InProgress".into()), 2);
    assert!(s.is_custom, "게임 중에도 유지(경기 중 데이터)");
    // 클라이언트 첫 화면(로비 없음)으로 나가면 끈다
    s.apply(WampEvent::GameflowPhase("None".into()), 3);
    assert!(!s.is_custom);
}

struct FakeSource(RefCell<Vec<Option<LcuCredentials>>>);
impl CredentialSource for FakeSource {
    fn read(&self) -> Option<LcuCredentials> {
        self.0.borrow_mut().remove(0)
    }
}

#[test]
fn reconnect_rereads_credentials() {
    let creds = |port| {
        Some(LcuCredentials {
            port,
            password: "pw".into(),
        })
    };
    let source = FakeSource(RefCell::new(vec![creds(51234), None, creds(60001)]));
    let mut r = Reconnector::default();
    assert_eq!(r.next_attempt(&source).map(|c| c.port), Some(51234));
    assert_eq!(r.next_attempt(&source).map(|c| c.port), None);
    assert_eq!(r.next_attempt(&source).map(|c| c.port), Some(60001));
}

#[test]
fn hidden_names_are_not_exposed() {
    let mut session = fixture("champ_select_mid_pick.json");
    // 랭크처럼 이름이 가려진 칸 — 계정 정보를 내보내면 안 된다
    session["theirTeam"][0]["nameVisibilityType"] = "HIDDEN".into();
    session["theirTeam"][1]
        .as_object_mut()
        .unwrap()
        .remove("nameVisibilityType");
    let d = normalize_session(&session, 0).unwrap();
    let hidden = &d.red.players[0];
    assert_eq!(
        (
            hidden.puuid.as_deref(),
            hidden.game_name.as_deref(),
            hidden.tag_line.as_deref()
        ),
        (None, None, None)
    );
    let unknown = &d.red.players[1];
    assert_eq!(
        (unknown.puuid.as_deref(), unknown.game_name.as_deref()),
        (None, None)
    );
    // 챔피언 정보는 그대로
    assert_eq!(hidden.champion_id, Some(897));
    assert_eq!(d.blue.players[0].game_name.as_deref(), Some("하늘바람"));
}

#[test]
fn identities_only_in_custom_lobbies() {
    let session = fixture("champ_select_mid_pick.json");
    let mut ranked = LcuState::default();
    ranked.apply(
        WampEvent::Lobby(Some(serde_json::json!({"gameConfig": {"isCustom": false}}))),
        0,
    );
    ranked.apply(WampEvent::ChampSelectSession(Some(session.clone())), 1);
    let d = ranked.draft.as_ref().unwrap();
    assert!(d
        .blue
        .players
        .iter()
        .chain(&d.red.players)
        .all(|p| p.puuid.is_none() && p.game_name.is_none() && p.tag_line.is_none()));
    assert_eq!(d.blue.bans[0], Some(777));

    let mut custom = LcuState::default();
    custom.apply(
        WampEvent::Lobby(Some(serde_json::json!({"gameConfig": {"isCustom": true}}))),
        0,
    );
    custom.apply(WampEvent::ChampSelectSession(Some(session)), 1);
    assert_eq!(
        custom.draft.as_ref().unwrap().red.players[2]
            .game_name
            .as_deref(),
        Some("달무리")
    );
}

/// 친구 목록 「관전하기」는 로비가 없다 — 게임 정보(gameflow session)의 사설방 표시로 판단한다.
#[test]
fn spectating_without_lobby_uses_gameflow_session() {
    let msg = serde_json::json!([8, "OnJsonApiEvent_lol-gameflow_v1_session", {
        "eventType": "Update",
        "uri": "/lol-gameflow/v1/session",
        "data": {"phase": "InProgress", "gameData": {"gameId": 7123456789_i64, "isCustomGame": true}}
    }])
    .to_string();
    let event = parse_wamp_message(&msg).expect("게임 정보 이벤트");
    let mut s = LcuState::default();
    s.apply(WampEvent::GameflowPhase("InProgress".into()), 0);
    s.apply(event, 0);
    assert!(s.is_custom);

    // 랭크 관전(게임 번호 있음·사설방 아님)이면 끈다
    s.apply(
        WampEvent::GameflowSession(Some(serde_json::json!({
            "phase": "InProgress",
            "gameData": {"gameId": 7123456790_i64, "isCustomGame": false}
        }))),
        1,
    );
    assert!(!s.is_custom);
}

/// 로비 단계의 게임 정보는 게임 번호가 0 이고 사설방 표시가 비어 있을 수 있다 — 로비 판단을 덮지 않는다.
#[test]
fn lobby_phase_gameflow_session_does_not_override_lobby() {
    let mut s = LcuState::default();
    s.apply(
        WampEvent::Lobby(Some(serde_json::json!({"gameConfig": {"isCustom": true}}))),
        0,
    );
    s.apply(
        WampEvent::GameflowSession(Some(serde_json::json!({
            "gameData": {"gameId": 0, "isCustomGame": false}
        }))),
        1,
    );
    assert!(s.is_custom);
    // 지워짐도 무시
    s.apply(WampEvent::GameflowSession(None), 2);
    assert!(s.is_custom);
}

/// 사설방을 한 뒤 랭크 로비로 가면 지난 판 게임 정보(번호·사설방 표시)가 늦게 올 수 있다 —
/// 게임 중(GameStart·InProgress·Reconnect)이 아닌 게임 정보로는 사설방을 켜지 않는다(랭크 밴픽 이름 노출 방지).
#[test]
fn stale_custom_session_outside_game_does_not_turn_custom_on() {
    let mut s = LcuState::default();
    s.apply(
        WampEvent::Lobby(Some(serde_json::json!({"gameConfig": {"isCustom": false}}))),
        0,
    );
    for phase in [
        "Lobby",
        "Matchmaking",
        "ReadyCheck",
        "ChampSelect",
        "EndOfGame",
    ] {
        s.apply(
            WampEvent::GameflowSession(Some(serde_json::json!({
                "phase": phase,
                "gameData": {"gameId": 7123456789_i64, "isCustomGame": true}
            }))),
            1,
        );
        assert!(!s.is_custom, "{phase} 단계 게임 정보로 켜지면 안 된다");
    }
}
