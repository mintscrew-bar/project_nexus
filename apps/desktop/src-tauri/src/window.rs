//! 본창 — 실제 넥서스 사이트를 띄운다. 이동 규칙은 nexus_core::classify_navigation.

use nexus_core::{classify_navigation, NavTarget};
use tauri::webview::NewWindowResponse;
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
    // 이어 붙인 결과가 사이트 출처일 때만 연다
    let Some(url) = nexus_core::join_site_path(&site_url(), path) else {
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

/// 이동 규칙대로 처리하고, 앱 창이 직접 이동해도 되면 true
fn route(app: &AppHandle, url: &Url, site: &Url) -> bool {
    match classify_navigation(url, site) {
        NavTarget::InApp => true,
        NavTarget::External => {
            let _ = app.opener().open_url(url.as_str(), None::<&str>);
            false
        }
        NavTarget::Blocked => false,
    }
}

fn create(app: &AppHandle, start: Url) {
    let site = site_url();
    let opener = app.clone();
    let popup_site = site.clone();
    let popup_app = app.clone();
    let builder = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::External(start))
        .title("Nexus")
        .inner_size(1280.0, 800.0)
        .min_inner_size(1024.0, 640.0)
        // 넥서스 출처에서만 window.nexusDesktop 을 연다(스크립트 안에서 출처 확인)
        .initialization_script(&crate::bridge::init_script())
        .on_navigation(move |url| route(&opener, url, &site))
        // target=_blank·window.open 도 같은 규칙 — 새 창은 절대 만들지 않는다.
        // 앱 안 주소면 본창에서 열고, 바깥 주소는 브라우저, 이상한 주소는 막는다.
        .on_new_window(move |url, _features| {
            if route(&popup_app, &url, &popup_site) {
                if let Some(main) = popup_app.get_webview_window(MAIN) {
                    let _ = main.navigate(url);
                }
            }
            NewWindowResponse::Deny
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
