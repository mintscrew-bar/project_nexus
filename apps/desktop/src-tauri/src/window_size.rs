//! 본창 크기 — 하나(1600×900)로 고정한다(2026-12-09 사용자 결정). 사이트는 늘 1600×900 기준으로 그리고,
//! 화면에 안 들어가면 들어가는 가장 큰 16:9 로 창을 줄이고 웹뷰 확대 배율로 내용도 같은 비율로 줄인다
//! (nexus_core::fit_window).

use nexus_core::fit_window;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{LogicalSize, WebviewWindow};

/// 지금 본창 확대 배율(f64 비트) — 페이지를 새로 열 때마다 다시 건다
static ZOOM_BITS: AtomicU64 = AtomicU64::new(0x3FF0_0000_0000_0000); // 1.0

pub fn current_zoom() -> f64 {
    f64::from_bits(ZOOM_BITS.load(Ordering::SeqCst))
}

/// 창이 있는 화면의 작업 영역(작업 표시줄 뺀 곳) — 논리 픽셀. 모르면 아주 크게(제한 없음)
pub fn work_area(window: &WebviewWindow) -> (f64, f64) {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    match monitor {
        Some(m) => {
            let scale = m.scale_factor().max(0.5);
            let area = m.work_area();
            (
                area.size.width as f64 / scale,
                area.size.height as f64 / scale,
            )
        }
        None => (f64::MAX, f64::MAX),
    }
}

/// 본창을 만든 직후 — 화면에 맞춘 크기와 확대 배율을 건다
pub fn apply_fit(window: &WebviewWindow) {
    let (ww, wh) = work_area(window);
    let fit = fit_window(ww, wh);
    ZOOM_BITS.store(fit.zoom.to_bits(), Ordering::SeqCst);
    let _ = window.set_size(LogicalSize::new(fit.width, fit.height));
    let _ = window.set_zoom(fit.zoom);
    let _ = window.center();
}
