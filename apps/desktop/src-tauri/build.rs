fn main() {
    // 앱 명령 목록(ACL 앱 매니페스트) — 타우리 2 는 원격 출처(넥서스 사이트)에서 부르는 앱 명령을
    // 기능(capabilities/site.json)에서 명시적으로 허용해야만 통과시킨다. 목록이 없으면 사이트의 모든
    // 다리 명령이 「Command … not allowed by ACL」로 거절된다(0.1.0~0.1.5 실기에서 상태·테두리·짝 맺기가
    // 전부 안 됐던 원인, 2026-12-08). 새 명령을 만들면 여기와 site.json 둘 다에 넣는다.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "desktop_version",
            "desktop_status",
            "desktop_pair",
            "desktop_unpair",
            "desktop_open_external",
            "desktop_set_autostart",
            "desktop_get_autostart",
            "desktop_window_minimize",
            "desktop_window_toggle_maximize",
            "desktop_window_close",
            "desktop_window_start_drag",
            "desktop_window_set_native_frame",
            "desktop_install_update",
            "desktop_window_size",
            "desktop_window_set_size",
        ]),
    ))
    .expect("타우리 빌드 준비 실패");
}
