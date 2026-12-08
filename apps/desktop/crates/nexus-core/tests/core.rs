use nexus_core::*;
use url::Url;

fn site() -> Url {
    Url::parse("https://labs-nexus.com").unwrap()
}
fn nav(u: &str) -> NavTarget {
    classify_navigation(&Url::parse(u).unwrap(), &site())
}

#[test]
fn nexus_pages_stay_in_app() {
    assert_eq!(nav("https://labs-nexus.com/lol/rooms/1"), NavTarget::InApp);
    assert_eq!(
        nav("https://labs-nexus.com/api/auth/discord"),
        NavTarget::InApp
    );
}

#[test]
fn discord_login_flow_stays_in_app() {
    assert_eq!(
        nav("https://discord.com/oauth2/authorize?client_id=1"),
        NavTarget::InApp
    );
    assert_eq!(
        nav("https://discord.com/api/oauth2/authorize?x=1"),
        NavTarget::InApp
    );
    assert_eq!(
        nav("https://discord.com/login?redirect_to=%2Foauth2"),
        NavTarget::InApp
    );
    assert_eq!(
        nav("https://newassets.hcaptcha.com/captcha/v1/x"),
        NavTarget::InApp
    );
}

#[test]
fn other_sites_open_in_browser() {
    assert_eq!(nav("https://discord.gg/abc"), NavTarget::External);
    assert_eq!(nav("https://discord.com/channels/1/2"), NavTarget::External);
    assert_eq!(nav("https://chzzk.naver.com/x"), NavTarget::External);
    assert_eq!(nav("https://labs-nexus.com.evil.com/"), NavTarget::External);
    assert_eq!(nav("http://labs-nexus.com/"), NavTarget::External);
}

#[test]
fn odd_schemes_are_blocked() {
    assert_eq!(nav("javascript:alert(1)"), NavTarget::Blocked);
    assert_eq!(nav("file:///C:/Windows/system32"), NavTarget::Blocked);
}

#[test]
fn deep_link_paths() {
    let p = |u: &str| deep_link_path(&Url::parse(u).unwrap());
    assert_eq!(
        p("nexus://open?path=/lol/rooms/abc").as_deref(),
        Some("/lol/rooms/abc")
    );
    assert_eq!(
        p("nexus://open?path=%2Flol%2Frooms%3Fx%3D1").as_deref(),
        Some("/lol/rooms?x=1")
    );
    assert_eq!(p("nexus://open?path=//evil.com"), None);
    assert_eq!(p("nexus://open?path=https://evil.com"), None);
    assert_eq!(p("nexus://open"), None);
    assert_eq!(p("nexus://other?path=/x"), None);
}

#[test]
fn me_response_classification() {
    assert_eq!(handle_me_response(200), KeyCheck::Valid);
    assert_eq!(handle_me_response(401), KeyCheck::Revoked);
    assert_eq!(handle_me_response(500), KeyCheck::Unknown);
    assert_eq!(handle_me_response(0), KeyCheck::Unknown);
}

#[test]
fn riot_installs_lists_league_dirs() {
    let json = r#"{"associated_client":{"D:/Riot Games/League of Legends/":"D:/Riot Games/Riot Client/RiotClientServices.exe","D:/Riot Games/VALORANT/live/":"x"},"rc_default":"x"}"#;
    assert_eq!(
        league_dirs_from_riot_installs(json),
        vec!["D:/Riot Games/League of Legends/".to_string()]
    );
    assert!(league_dirs_from_riot_installs("not json").is_empty());
}

#[test]
fn deep_link_rejects_tricky_paths() {
    let p = |u: &str| deep_link_path(&Url::parse(u).unwrap());
    // 탭·줄바꿈은 주소 해석에서 지워져 //evil.com 이 된다
    assert_eq!(p("nexus://open?path=/%09/evil.com"), None);
    assert_eq!(p("nexus://open?path=/%0A/evil.com"), None);
    assert_eq!(p("nexus://open?path=/%5Cevil.com"), None);
    assert_eq!(p("nexus://open?path=/lol%5Crooms"), None);
    assert_eq!(p("nexus://open?path=/%2F%2Fevil.com"), None);
    // 평범한 경로·쿼리는 그대로
    assert_eq!(
        p("nexus://open?path=/lol/rooms/a-b_c?tab=1").as_deref(),
        Some("/lol/rooms/a-b_c?tab=1")
    );
}

#[test]
fn site_path_join_stays_on_site() {
    let site = Url::parse("https://labs-nexus.com").unwrap();
    assert_eq!(
        join_site_path(&site, "/lol/rooms/1")
            .map(|u| u.to_string())
            .as_deref(),
        Some("https://labs-nexus.com/lol/rooms/1")
    );
    assert_eq!(join_site_path(&site, "//evil.com/x"), None);
    assert_eq!(join_site_path(&site, "/\t/evil.com"), None);
}

#[test]
fn streamer_and_google_login_flows_stay_in_app() {
    // 치지직 계정 연결 — 치지직 인증 화면과 네이버 로그인
    assert_eq!(
        nav("https://chzzk.naver.com/account-interlock?clientId=x&redirectUri=y"),
        NavTarget::InApp
    );
    assert_eq!(
        nav("https://nid.naver.com/nidlogin.login?mode=form"),
        NavTarget::InApp
    );
    // 구글 로그인
    assert_eq!(
        nav("https://accounts.google.com/o/oauth2/v2/auth?client_id=x"),
        NavTarget::InApp
    );
    assert_eq!(
        nav("https://accounts.google.com/v3/signin/identifier?x=1"),
        NavTarget::InApp
    );
    // 그 밖의 치지직·구글 주소는 브라우저로
    assert_eq!(nav("https://chzzk.naver.com/live/abc"), NavTarget::External);
    assert_eq!(
        nav("https://www.google.com/search?q=x"),
        NavTarget::External
    );
    assert_eq!(nav("https://nid.naver.com.evil.com/"), NavTarget::External);
}

#[test]
fn popup_policy() {
    let p = |u: &str| popup_action(&Url::parse(u).unwrap(), &site());
    // 넥서스 새 창(방송 조작 패널·target=_blank) → 지금 화면을 덮지 않고 넥서스 창을 하나 더
    assert_eq!(
        p("https://labs-nexus.com/broadcast-control"),
        PopupAction::OpenAppWindow
    );
    // 로그인 흐름 팝업은 그대로 앱 안 새 창으로
    assert_eq!(
        p("https://discord.com/oauth2/authorize?x=1"),
        PopupAction::OpenAppWindow
    );
    assert_eq!(p("https://chzzk.naver.com/live/abc"), PopupAction::External);
    assert_eq!(p("javascript:alert(1)"), PopupAction::Deny);
}

#[test]
fn me_body_gives_owner_user_id() {
    assert_eq!(
        me_user_id(r#"{"deviceId":"d1","userId":"u1","username":"x"}"#).as_deref(),
        Some("u1")
    );
    assert_eq!(me_user_id(r#"{"deviceId":"d1"}"#), None);
    assert_eq!(me_user_id("not json"), None);
}

#[test]
fn update_install_timing() {
    use UpdateTrigger::*;
    // 종료할 때는 언제든 설치
    assert!(should_install_update_now(Quit, Some("ChampSelect")));
    // 자동 시작으로 조용히 켜졌을 때 — 게임·밴픽 중이 아니면 바로
    assert!(should_install_update_now(HiddenStartup, None));
    assert!(should_install_update_now(HiddenStartup, Some("Lobby")));
    assert!(!should_install_update_now(
        HiddenStartup,
        Some("ChampSelect")
    ));
    assert!(!should_install_update_now(
        HiddenStartup,
        Some("InProgress")
    ));
    assert!(!should_install_update_now(HiddenStartup, Some("GameStart")));
    assert!(!should_install_update_now(HiddenStartup, Some("Reconnect")));
    // 쓰는 중(창을 열고 켰거나 6시간마다 확인)에는 받아 두기만
    assert!(!should_install_update_now(Periodic, None));
}

#[test]
fn live_recording_only_while_in_game_and_enabled() {
    use nexus_core::should_record_live_client;
    // 기록 모드가 켜져 있고 게임 화면(플레이·관전)일 때만 실시간 데이터를 저장한다
    assert!(should_record_live_client(true, Some("InProgress")));
    assert!(!should_record_live_client(false, Some("InProgress")));
    assert!(!should_record_live_client(true, Some("ChampSelect")));
    assert!(!should_record_live_client(true, Some("Lobby")));
    assert!(!should_record_live_client(true, None));
    // 결과창(통계 대기·종료 직전) 사이에도 마지막 상태가 남아 있을 수 있어 한 번 더 받는다
    assert!(should_record_live_client(true, Some("WaitingForStats")));
}

#[test]
fn restart_for_update_only_outside_game() {
    use nexus_core::can_restart_for_update;
    // 제목 표시줄 「다시 시작」 — 밴픽·게임 중에는 앱을 내리지 않는다
    for busy in [
        "ChampSelect",
        "GameStart",
        "InProgress",
        "Reconnect",
        "WaitingForStats",
    ] {
        assert!(!can_restart_for_update(Some(busy)), "{busy}");
    }
    for idle in ["None", "Lobby", "Matchmaking", "EndOfGame", "PreEndOfGame"] {
        assert!(can_restart_for_update(Some(idle)), "{idle}");
    }
    // 롤이 꺼져 있으면(단계 모름) 다시 시작해도 된다
    assert!(can_restart_for_update(None));
}

#[test]
fn lol_activity_from_gameflow() {
    use nexus_core::{lol_activity, LolActivity, LolActivityKind};
    // 친구창 「밴픽 중 · 게임 중」 — 롤 게임 흐름 단계에서
    assert_eq!(
        lol_activity(Some("ChampSelect"), true),
        Some(LolActivity {
            kind: LolActivityKind::ChampSelect,
            custom: true
        })
    );
    for p in ["GameStart", "InProgress", "Reconnect"] {
        assert_eq!(
            lol_activity(Some(p), false),
            Some(LolActivity {
                kind: LolActivityKind::InGame,
                custom: false
            }),
            "{p}"
        );
    }
    // 그 밖(로비·대기열·결과창·롤 꺼짐)은 활동 없음 — 친구창은 온라인/방 상태
    for p in [
        "None",
        "Lobby",
        "Matchmaking",
        "ReadyCheck",
        "WaitingForStats",
        "EndOfGame",
    ] {
        assert_eq!(lol_activity(Some(p), true), None, "{p}");
    }
    assert_eq!(lol_activity(None, false), None);
    // 서버로 보내는 모양
    let v = serde_json::to_value(lol_activity(Some("InProgress"), true)).unwrap();
    assert_eq!(v, serde_json::json!({ "kind": "inGame", "custom": true }));
}

// 친구창 롤 활동 알림 — 바뀌면 바로, 같은 활동이면 1분마다(밴픽 중 세션 변화가 잦아도 1분 알림은 끊기지 않게)
#[test]
fn presence_due_sends_on_change_and_heartbeat() {
    use std::time::Duration;
    let hb = Duration::from_secs(60);
    let pick = lol_activity(Some("ChampSelect"), true);
    let game = lol_activity(Some("InProgress"), true);
    // 바뀜 → 바로
    assert!(presence_due(&pick, &None, Duration::from_secs(1), hb));
    assert!(presence_due(&game, &pick, Duration::from_secs(1), hb));
    assert!(presence_due(&None, &game, Duration::from_secs(1), hb));
    // 같은 활동 — 1분 전이면 안 보냄, 1분 지나면 보냄(밴픽 세션 이벤트가 몇 초마다 와도)
    assert!(!presence_due(&pick, &pick, Duration::from_secs(5), hb));
    assert!(presence_due(&pick, &pick, Duration::from_secs(61), hb));
    // 활동 없음이 이어지면 보내지 않는다
    assert!(!presence_due(&None, &None, Duration::from_secs(600), hb));
}

// 창 크기 — 롤 클라이언트처럼 16:9 세 가지, 화면은 1280×720 기준으로 통째로 확대·축소
#[test]
fn window_presets_like_lol_client() {
    assert_eq!(WindowSize::ALL.len(), 3);
    assert_eq!(WindowSize::Small.logical(), (1024.0, 576.0));
    assert_eq!(WindowSize::Medium.logical(), (1280.0, 720.0));
    assert_eq!(WindowSize::Large.logical(), (1600.0, 900.0));
    // 사이트는 언제나 1280×720 으로 그린다 — 작은 창 0.8배, 큰 창 1.25배
    assert_eq!(WindowSize::Small.zoom(), 0.8);
    assert_eq!(WindowSize::Medium.zoom(), 1.0);
    assert_eq!(WindowSize::Large.zoom(), 1.25);
    assert_eq!(WindowSize::parse("1600x900"), Some(WindowSize::Large));
    assert_eq!(WindowSize::parse(" 1024x576\n"), Some(WindowSize::Small));
    assert_eq!(WindowSize::parse("800x600"), None);
    assert_eq!(WindowSize::Large.id(), "1600x900");
}

#[test]
fn window_size_fits_work_area() {
    // 1920×1080 화면 125% 배율 → 작업 영역 약 1536×824(논리) — 1600×900 은 안 들어간다
    assert!(WindowSize::Medium.fits(1536.0, 824.0));
    assert!(!WindowSize::Large.fits(1536.0, 824.0));
    // 저장한 크기가 들어가면 그대로, 안 들어가면 들어가는 것 중 가장 큰 것, 아무것도 안 들어가면 가장 작은 것
    assert_eq!(
        choose_window_size(Some(WindowSize::Large), 1920.0, 1040.0),
        WindowSize::Large
    );
    assert_eq!(
        choose_window_size(Some(WindowSize::Large), 1536.0, 824.0),
        WindowSize::Medium
    );
    assert_eq!(choose_window_size(None, 2560.0, 1400.0), WindowSize::Medium);
    assert_eq!(choose_window_size(None, 1200.0, 700.0), WindowSize::Small);
    assert_eq!(choose_window_size(None, 900.0, 500.0), WindowSize::Small);
}
