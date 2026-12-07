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
