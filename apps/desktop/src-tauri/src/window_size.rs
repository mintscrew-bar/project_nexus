//! 본창 크기 — 롤 클라이언트처럼 16:9 세 가지(1024×576 · 1280×720 · 1600×900) 중에서 고른다.
//! 사이트는 언제나 1280×720 기준으로 그리고, 웹뷰 확대 배율로 통째로 키우고 줄인다(nexus_core::WindowSize).
//! 고른 크기는 앱 설정 폴더 `window-size.txt` 에 남긴다.

use nexus_core::{choose_window_size, WindowSize};
use std::sync::atomic::{AtomicU8, Ordering};
use tauri::{AppHandle, LogicalSize, Manager, WebviewWindow};

/// 지금 본창 크기 — 페이지를 새로 열 때마다 확대 배율을 다시 건다
static CURRENT: AtomicU8 = AtomicU8::new(1);

fn to_index(size: WindowSize) -> u8 {
    WindowSize::ALL.iter().position(|s| *s == size).unwrap_or(1) as u8
}

pub fn current() -> WindowSize {
    WindowSize::ALL
        .get(CURRENT.load(Ordering::SeqCst) as usize)
        .copied()
        .unwrap_or(WindowSize::DEFAULT)
}

fn file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("window-size.txt"))
}

pub fn load(app: &AppHandle) -> Option<WindowSize> {
    let raw = std::fs::read_to_string(file(app)?).ok()?;
    WindowSize::parse(&raw)
}

fn save(app: &AppHandle, size: WindowSize) {
    if let Some(path) = file(app) {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(path, size.id());
    }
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

/// 창 크기와 확대 배율을 건다. 바뀌면 화면 가운데로(화면 밖으로 나가지 않게)
pub fn apply(window: &WebviewWindow, size: WindowSize, recenter: bool) {
    CURRENT.store(to_index(size), Ordering::SeqCst);
    let (w, h) = size.logical();
    let _ = window.set_size(LogicalSize::new(w, h));
    let _ = window.set_zoom(size.zoom());
    if recenter {
        let _ = window.center();
    }
}

/// 본창을 만든 직후 — 저장한 크기(화면에 들어가는 것)로
pub fn apply_saved(app: &AppHandle, window: &WebviewWindow) {
    let (ww, wh) = work_area(window);
    let size = choose_window_size(load(app), ww, wh);
    apply(window, size, false);
}

/// 설정에서 고른 크기 — 화면에 안 들어가면 거절
pub fn choose(app: &AppHandle, window: &WebviewWindow, size: WindowSize) -> Result<(), String> {
    let (ww, wh) = work_area(window);
    if !size.fits(ww, wh) {
        return Err("이 화면에는 들어가지 않는 크기예요".into());
    }
    save(app, size);
    apply(window, size, true);
    Ok(())
}
