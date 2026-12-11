//! 넥서스 데스크톱 앱 (docs/features/2026-12-07-nexus-desktop-design.md).
//!
//! - 본창: 실제 넥서스 사이트. 닫으면 창(웹뷰)을 없애고 트레이에 본체만 남는다.
//! - 본체: 롤 클라이언트(LCU)를 읽어 상태를 쌓는다(읽기만).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bridge;
mod device_key;
mod diag;
mod draft_sender;
mod eog_sender;
mod lcu_client;
mod live_recorder;
mod live_sender;
mod presence_sender;
mod recorder;
mod splash;
mod tray;
mod updater;
mod window;
mod window_size;

use nexus_lcu::LcuState;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tauri::{Manager, RunEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_deep_link::DeepLinkExt;
use tokio::sync::watch;

/// 자동 시작으로 켜질 때 붙는 인자 — 창 없이 트레이로만 시작한다
pub const HIDDEN_ARG: &str = "--hidden";

/// 앱 전체가 나눠 쓰는 상태
pub struct AppState {
    pub recorder: Arc<recorder::Recorder>,
    pub lcu: watch::Receiver<LcuState>,
    pub tray: Mutex<Option<tray::TrayItems>>,
    /// PC 열쇠를 갖고 있는지 — 시작 시 보관함, 이후 열쇠 확인 결과로 갱신
    pub paired: AtomicBool,
    /// 열쇠 주인 계정 id — /desktop/me 로 확인한 값(확인 전이면 None)
    pub paired_user: Mutex<Option<String>>,
    /// 받아 두고 아직 설치하지 않은 업데이트
    pub pending_update: Mutex<Option<updater::PendingUpdate>>,
    /// 받는 중인 새 버전(시작 창 「v0.1.8 → v0.1.9」)
    pub downloading: Mutex<Option<String>>,
}

fn main() {
    let (lcu_tx, lcu_rx) = watch::channel(LcuState::default());

    tauri::Builder::default()
        // 두 번째 실행은 기존 창을 앞으로 (nexus:// 링크는 deep-link 기능이 넘겨준다)
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            window::show_main(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN_ARG]),
        ))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            bridge::desktop_version,
            bridge::desktop_status,
            bridge::desktop_pair,
            bridge::desktop_unpair,
            bridge::desktop_open_external,
            bridge::desktop_set_autostart,
            bridge::desktop_get_autostart,
            bridge::desktop_window_minimize,
            bridge::desktop_window_toggle_maximize,
            bridge::desktop_window_close,
            bridge::desktop_window_start_drag,
            bridge::desktop_window_set_native_frame,
            bridge::desktop_install_update,
            bridge::desktop_window_size,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let data_dir = app.path().app_data_dir()?;
            let recorder = Arc::new(recorder::Recorder::new(data_dir.join("recordings")));

            app.manage(AppState {
                recorder: recorder.clone(),
                lcu: lcu_rx.clone(),
                tray: Mutex::new(None),
                paired: AtomicBool::new(device_key::load().is_some()),
                pending_update: Mutex::new(None),
                downloading: Mutex::new(None),
                paired_user: Mutex::new(None),
            });

            let items = tray::build(app)?;
            *app.state::<AppState>().tray.lock().unwrap() = Some(items);

            // 자동 실행은 처음 한 번만 켜 둔다(이후엔 사용자가 정한 대로)
            let marker = data_dir.join("autostart-initialized");
            if !marker.exists() {
                let _ = std::fs::create_dir_all(&data_dir);
                let _ = app.autolaunch().enable();
                let _ = std::fs::write(&marker, "1");
            }

            // nexus://open?path=/x → 앱 창의 그 경로
            #[cfg(debug_assertions)]
            let _ = app.deep_link().register_all();
            let link_handle = handle.clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    if let Some(path) = nexus_core::deep_link_path(&url) {
                        window::open_path(&link_handle, &path);
                    }
                }
            });
            let opened_by_link = match app.deep_link().get_current() {
                Ok(Some(urls)) => urls
                    .iter()
                    .filter_map(nexus_core::deep_link_path)
                    .next_back()
                    .map(|path| window::open_path(&handle, &path))
                    .is_some(),
                _ => false,
            };

            // 앱 진단 기록(2026-12-11, 게임 중 느려짐 조사용) — CPU·GPU·롤 연결을 파일과 서버에
            diag::spawn(
                lcu_tx.subscribe(),
                data_dir.clone(),
                app.package_info().version.to_string(),
            );
            live_recorder::spawn(lcu_tx.subscribe(), recorder.clone());
            presence_sender::spawn(lcu_tx.subscribe());
            lcu_client::spawn(lcu_tx.clone(), recorder);
            // 사설방 게임이 끝나면 결과창을 넥서스로(방송용 임시 결과)
            eog_sender::spawn(handle.clone(), lcu_rx.clone());
            // 사설방 밴픽을 넥서스로(방송 밴픽 오버레이) — 송출 중인 방이 있을 때만 오버레이에 뜬다
            draft_sender::spawn(lcu_rx.clone());
            // 사설방 게임을 관전 중이면 실시간 경기 데이터를 넥서스로(방송 경기 중 오버레이)
            live_sender::spawn(lcu_rx.clone());
            tray::watch_status(handle.clone(), lcu_rx.clone());
            device_key::spawn_periodic_check(handle.clone());

            // 직접 켰으면 시작 창(업데이트 확인·설치)이 먼저 뜨고, 끝나면 updater 가 본창을 연다
            let hidden = std::env::args().any(|a| a == HIDDEN_ARG);
            let mode = if hidden {
                updater::StartMode::Hidden
            } else if opened_by_link {
                updater::StartMode::Link
            } else {
                updater::StartMode::Window
            };
            updater::spawn(handle.clone(), mode);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("넥서스 앱을 시작하지 못했습니다")
        .run(|_app, event| {
            // 창을 닫아도 종료하지 않는다 — 트레이 「종료」(exit(0))만 끝낸다
            if let RunEvent::ExitRequested { api, code, .. } = event {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        });
}
