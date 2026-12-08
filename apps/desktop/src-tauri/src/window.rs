//! 본창 — 실제 넥서스 사이트를 띄운다. 이동 규칙은 nexus_core::classify_navigation.

use nexus_core::{classify_navigation, popup_action, NavTarget, PopupAction};
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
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
    // 앱 홈에서 시작한다(앱 틀은 사이트가 그린다)
    let home = site_url().join("/desktop").unwrap_or_else(|_| site_url());
    create(app, home);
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

/// 보조 창 번호 — 라벨 `site-1`, `site-2` … (권한 설정 site.json 의 `site-*`)
static NEXT_SECONDARY: AtomicU32 = AtomicU32::new(1);

fn create(app: &AppHandle, start: Url) {
    // 본창은 롤 클라이언트처럼 고정 크기 셋 중 하나 — 만든 뒤 저장한 크기로 맞춘다(window_size)
    if let Some(window) = build_site_window(app, MAIN, start, (1280.0, 720.0)) {
        crate::window_size::apply_saved(app, &window);
    }
}

/// 넥서스 새 창 요청(방송 조작 패널·target=_blank) — 지금 화면을 덮지 않고 같은 규칙의 창을 하나 더
fn create_secondary(app: &AppHandle, start: Url) {
    let label = format!("site-{}", NEXT_SECONDARY.fetch_add(1, Ordering::SeqCst));
    let _ = build_site_window(app, &label, start, (1240.0, 860.0));
}

/// 사이트 창 — 본창·보조 창 공통. 다리 스크립트·이동 규칙·새 창 규칙이 같다.
fn build_site_window(
    app: &AppHandle,
    label: &str,
    start: Url,
    size: (f64, f64),
) -> Option<tauri::WebviewWindow> {
    let is_main = label == MAIN;
    let site = site_url();
    let opener = app.clone();
    let popup_site = site.clone();
    let popup_app = app.clone();
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(start))
        .title("Nexus")
        // 기본 테두리로 시작한다 — 본창은 사이트 앱 틀이 그려지면 숨기고(다리), 보조 창은 그대로 쓴다.
        // 사이트가 안 떠도(서버 오류·오프라인) 창을 옮기고 닫을 수 있다
        .inner_size(size.0, size.1)
        // 본창은 크기를 끌어 바꾸지 않는다(설정에서 세 가지 중 고른다, 최대화 없음 — 롤 클라이언트처럼).
        // 보조 창(방송 조작 등)은 평범한 창
        .resizable(!is_main)
        .maximizable(!is_main)
        .min_inner_size(1024.0, if is_main { 576.0 } else { 640.0 })
        // 넥서스 출처에서만 window.nexusDesktop 을 연다(스크립트 안에서 출처 확인)
        .initialization_script(crate::bridge::init_script(label == MAIN))
        .on_navigation(move |url| route(&opener, url, &site))
        // 페이지를 새로 열 때마다 본창 확대 배율을 다시 건다(사이트는 늘 1280×720 기준으로 그린다)
        .on_page_load(move |webview, payload| {
            if is_main
                && matches!(
                    payload.event(),
                    PageLoadEvent::Started | PageLoadEvent::Finished
                )
            {
                let _ = webview.set_zoom(crate::window_size::current().zoom());
            }
        })
        // target=_blank·window.open — 바깥 주소는 브라우저, 앱 안 주소는 같은 규칙의 창을 하나 더,
        // 이상한 주소는 막는다. 웹뷰가 규칙 없이 직접 새 창을 만들게 두지 않는다.
        .on_new_window(move |url, _features| {
            match popup_action(&url, &popup_site) {
                PopupAction::OpenAppWindow => {
                    let app = popup_app.clone();
                    // 콜백 안에서 바로 창을 만들지 않고 넘긴다(웹뷰 콜백 중 창 생성 교착 방지)
                    tauri::async_runtime::spawn(async move { create_secondary(&app, url) });
                }
                PopupAction::External => {
                    let _ = popup_app.opener().open_url(url.as_str(), None::<&str>);
                }
                PopupAction::Deny => {}
            }
            NewWindowResponse::Deny
        });
    // 배경음악이 사용자 동작 없이도 이어지게. 이 인자를 주면 기본 인자를 덮어쓰므로 기본값을 같이 적는다.
    #[cfg(windows)]
    let builder = builder.additional_browser_args(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required",
    );
    match builder.build() {
        Ok(window) => Some(window),
        Err(error) => {
            eprintln!("[nexus] 창을 열지 못했습니다: {error}");
            None
        }
    }
}
