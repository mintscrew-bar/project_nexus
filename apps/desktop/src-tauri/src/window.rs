//! 본창 — 실제 넥서스 사이트를 띄운다. 이동 규칙은 nexus_core::classify_navigation.

use nexus_core::{classify_navigation, NavTarget};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use url::Url;

pub const MAIN: &str = "main";

/// 빌드 때 정하는 사이트 주소. 기본은 운영.
pub fn site_url() -> Url {
    let raw = option_env!("NEXUS_SITE_URL").unwrap_or("https://labs-nexus.com");
    Url::parse(raw).expect("NEXUS_SITE_URL 이 올바른 주소가 아닙니다")
}

/// 창이 있으면 앞으로, 없으면 새로 연다
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    create(app, site_url());
}

/// 사이트 안 경로(`/lol/rooms/abc`)로 연다 — nexus:// 링크
pub fn open_path(app: &AppHandle, path: &str) {
    let Ok(url) = site_url().join(path) else {
        return;
    };
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.navigate(url);
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    create(app, url);
}

fn create(app: &AppHandle, start: Url) {
    let site = site_url();
    let opener = app.clone();
    let builder = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::External(start))
        .title("Nexus")
        .inner_size(1280.0, 800.0)
        .min_inner_size(1024.0, 640.0)
        // 넥서스 출처에서만 window.nexusDesktop 을 연다(스크립트 안에서 출처 확인)
        .initialization_script(&crate::bridge::init_script())
        .on_navigation(move |url| match classify_navigation(url, &site) {
            NavTarget::InApp => true,
            NavTarget::External => {
                let _ = opener.opener().open_url(url.as_str(), None::<&str>);
                false
            }
            NavTarget::Blocked => false,
        });
    // 배경음악이 사용자 동작 없이도 이어지게. 이 인자를 주면 기본 인자를 덮어쓰므로 기본값을 같이 적는다.
    #[cfg(windows)]
    let builder = builder.additional_browser_args(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required",
    );
    if let Err(error) = builder.build() {
        eprintln!("[nexus] 창을 열지 못했습니다: {error}");
    }
}
