//! 사이트(원격 출처)가 부르는 앱 명령 — 타우리 2 는 원격 출처의 앱 명령을 ACL 로 허용해야만 통과시킨다.
//! 명령을 만들고 build.rs(앱 매니페스트)나 capabilities/site.json(허용) 중 하나를 빠뜨리면 실기에서만
//! 「not allowed by ACL」로 조용히 거절된다(0.1.0~0.1.5 가 그랬다). 세 곳이 같은지 여기서 막는다.

use std::collections::BTreeSet;

const MAIN_RS: &str = include_str!("../../../src-tauri/src/main.rs");
const BUILD_RS: &str = include_str!("../../../src-tauri/build.rs");
const SITE_JSON: &str = include_str!("../../../src-tauri/capabilities/site.json");

fn handler_commands() -> BTreeSet<String> {
    let start = MAIN_RS
        .find("generate_handler![")
        .expect("generate_handler 없음");
    let end = start + MAIN_RS[start..].find(']').unwrap();
    MAIN_RS[start..end]
        .split(|c: char| c == ',' || c.is_whitespace())
        .filter_map(|t| t.strip_prefix("bridge::"))
        .map(str::to_string)
        .collect()
}

fn manifest_commands() -> BTreeSet<String> {
    BUILD_RS
        .split('"')
        .skip(1)
        .step_by(2)
        .filter(|s| s.starts_with("desktop_"))
        .map(str::to_string)
        .collect()
}

fn allowed_commands() -> BTreeSet<String> {
    let json: serde_json::Value = serde_json::from_str(SITE_JSON).unwrap();
    json["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|p| p.as_str()?.strip_prefix("allow-"))
        .map(|p| p.replace('-', "_"))
        .collect()
}

#[test]
fn every_site_command_is_registered_and_allowed() {
    let handlers = handler_commands();
    assert!(handlers.len() >= 10, "명령 목록을 못 읽음: {handlers:?}");
    assert_eq!(
        handlers,
        manifest_commands(),
        "build.rs 앱 매니페스트와 다름"
    );
    assert_eq!(
        handlers,
        allowed_commands(),
        "capabilities/site.json 허용 목록과 다름"
    );
}

#[test]
fn site_capability_is_remote_nexus_only() {
    let json: serde_json::Value = serde_json::from_str(SITE_JSON).unwrap();
    assert_eq!(json["remote"]["urls"][0], "https://labs-nexus.com/*");
}
