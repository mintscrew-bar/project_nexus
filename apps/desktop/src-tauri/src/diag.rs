//! 앱 진단 기록(2026-12-11) — 「앱을 켜고 랭크를 하면 게임이 느려진 느낌」 원인 찾기용. 원인을 찾으면 뺀다.
//!
//! 밴픽·게임 중엔 10초마다, 그 밖에는 1분마다 잰다:
//! - 앱 본체·웹뷰(앱 아래 자식 프로세스) CPU·메모리, 컴퓨터 전체 CPU
//! - GPU(3D) 사용률 — 웹뷰·롤 게임·전체 (밴픽·게임 중 30초마다, 성능 카운터로 읽어 게임 프로세스를 열지 않는다)
//! - 롤 연결 상태·단계, 롤 클라이언트 찾기(lcu_client) 횟수와 걸린 시간
//!
//! **롤 게임 프로세스는 열지 않는다.** 프로세스 목록은 스냅숏(이름·부모 번호만)으로 보고,
//! 실제로 여는 건 넥서스 앱 자신과 그 아래 웹뷰 프로세스뿐이다.
//! (롤 클라이언트 찾기에 쓰는 sysinfo 는 처음 보는 프로세스를 전부 읽기 권한으로 연다 — 그래서 여기선 쓰지 않는다)
//!
//! 기록은 앱 데이터 폴더 `diag.log`(한 줄에 하나, 5MB 넘으면 켤 때 새로)와
//! 넥서스 서버(POST /api/desktop/diag/app, 1분마다 묶어서) 두 곳에 남는다.

use crate::{device_key, window};
use nexus_core::diag::{cpu_percent, descendants, sample_every};
use nexus_lcu::LcuState;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::watch;

/// 롤 클라이언트 찾기 횟수·걸린 시간(마이크로초) — 측정 때마다 읽고 0으로
static SCANS: AtomicU64 = AtomicU64::new(0);
static SCAN_US: AtomicU64 = AtomicU64::new(0);

/// lcu_client 가 롤 클라이언트를 한 번 찾을 때마다 부른다
pub fn note_scan(took: Duration) {
    SCANS.fetch_add(1, Ordering::Relaxed);
    SCAN_US.fetch_add(took.as_micros() as u64, Ordering::Relaxed);
}

const LOG_MAX_BYTES: u64 = 5 * 1024 * 1024;
const FLUSH_EVERY: Duration = Duration::from_secs(60);
const FLUSH_AT: usize = 6;
/// GPU 는 밴픽·게임 중 측정 세 번에 한 번(30초마다) — 성능 카운터 읽기도 공짜는 아니다
const GPU_EVERY_NTH: u64 = 3;

fn r1(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}

pub fn spawn(lcu: watch::Receiver<LcuState>, dir: PathBuf, version: String) {
    tauri::async_runtime::spawn(async move {
        let log_path = dir.join("diag.log");
        if std::fs::metadata(&log_path).is_ok_and(|m| m.len() > LOG_MAX_BYTES) {
            let _ = std::fs::remove_file(&log_path);
        }
        let mut probe = Probe::default();
        let mut buffer: Vec<Value> = Vec::new();
        let mut last_flush = Instant::now();
        let mut active_count: u64 = 0;
        loop {
            let phase = lcu.borrow().phase.clone();
            let every = sample_every(phase.as_deref());
            tokio::time::sleep(every).await;

            let (phase, connection) = {
                let s = lcu.borrow();
                (s.phase.clone(), format!("{:?}", s.connection))
            };
            let active = sample_every(phase.as_deref()) < Duration::from_secs(60);
            let with_gpu = active && active_count.is_multiple_of(GPU_EVERY_NTH);
            if active {
                active_count += 1;
            }
            // 측정은 GPU 카운터 1초 대기가 있어 블로킹 스레드에서
            let joined = tauri::async_runtime::spawn_blocking(move || {
                let m = probe.measure(with_gpu);
                (probe, m)
            })
            .await;
            let Ok((back, m)) = joined else {
                probe = Probe::default();
                continue;
            };
            probe = back;

            let sample = json!({
                "t": SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or_default(),
                "ver": version,
                "phase": phase,
                "lcu": connection,
                "appCpu": m.app_cpu.map(r1),
                "wvCpu": m.webview_cpu.map(r1),
                "wvN": m.webview_procs,
                "appMB": r1(m.app_mb),
                "wvMB": r1(m.webview_mb),
                "sysCpu": m.system_cpu.map(r1),
                "game": m.game_running,
                "gpuWv": m.gpu.map(|g| r1(g.0)),
                "gpuGame": m.gpu.map(|g| r1(g.1)),
                "gpu3d": m.gpu.map(|g| r1(g.2)),
                "scans": SCANS.swap(0, Ordering::Relaxed),
                "scanMs": r1(SCAN_US.swap(0, Ordering::Relaxed) as f64 / 1000.0),
            });
            if let Ok(mut file) = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&log_path)
            {
                let _ = writeln!(file, "{sample}");
            }
            buffer.push(sample);
            if buffer.len() >= FLUSH_AT || last_flush.elapsed() >= FLUSH_EVERY {
                let samples = std::mem::take(&mut buffer);
                last_flush = Instant::now();
                send(samples).await;
            }
        }
    });
}

/// 서버로 — 짝(PC 열쇠)이 없으면 보내지 않는다. 실패해도 다시 보내지 않는다(파일에는 남아 있다)
async fn send(samples: Vec<Value>) {
    let Some(key) = device_key::load() else {
        return;
    };
    let Ok(url) = window::site_url().join("/api/desktop/diag/app") else {
        return;
    };
    let _ = reqwest::Client::new()
        .post(url)
        .header("Authorization", format!("Device {key}"))
        .json(&json!({ "samples": samples }))
        .timeout(Duration::from_secs(10))
        .send()
        .await;
}

/// 한 번 잰 값
#[derive(Default)]
struct Measured {
    app_cpu: Option<f64>,
    webview_cpu: Option<f64>,
    webview_procs: usize,
    app_mb: f64,
    webview_mb: f64,
    system_cpu: Option<f64>,
    game_running: bool,
    /// (웹뷰, 롤 게임, 전체) 3D 사용률
    gpu: Option<(f64, f64, f64)>,
}

/// 직전 측정값 — CPU 는 두 측정 사이 증가량으로 계산한다
#[derive(Default)]
struct Probe {
    last_at: Option<Instant>,
    /// 프로세스별 누적 CPU 시간(100ns)
    last_times: HashMap<u32, u64>,
    /// 컴퓨터 전체 (쉼, 커널, 사용자) 누적 시간
    last_system: Option<(u64, u64, u64)>,
}

const GAME_PROCESS: &str = "League of Legends.exe";

impl Probe {
    #[cfg(windows)]
    fn measure(&mut self, with_gpu: bool) -> Measured {
        let now = Instant::now();
        let elapsed = self.last_at.map(|t| now - t);
        self.last_at = Some(now);

        let procs = win::snapshot();
        let own = std::process::id();
        let pairs: Vec<(u32, u32)> = procs.iter().map(|p| (p.0, p.1)).collect();
        let kids = descendants(own, &pairs);
        let game_pid = procs
            .iter()
            .find(|p| p.2.eq_ignore_ascii_case(GAME_PROCESS))
            .map(|p| p.0);

        let mut m = Measured {
            webview_procs: kids.len(),
            game_running: game_pid.is_some(),
            ..Default::default()
        };
        let mut times = HashMap::new();
        let mut webview_cpu = 0.0;
        let mut have_webview_cpu = false;
        for &pid in std::iter::once(&own).chain(kids.iter()) {
            let Some((cpu_time, working_set)) = win::process_times_and_memory(pid) else {
                continue;
            };
            times.insert(pid, cpu_time);
            let mb = working_set as f64 / 1_048_576.0;
            let cpu = match (elapsed, self.last_times.get(&pid)) {
                (Some(e), Some(&before)) => Some(cpu_percent(cpu_time.saturating_sub(before), e)),
                _ => None,
            };
            if pid == own {
                m.app_mb = mb;
                m.app_cpu = cpu;
            } else {
                m.webview_mb += mb;
                if let Some(c) = cpu {
                    webview_cpu += c;
                    have_webview_cpu = true;
                }
            }
        }
        if have_webview_cpu {
            m.webview_cpu = Some(webview_cpu);
        }
        self.last_times = times;

        if let Some((idle, kernel, user)) = win::system_times() {
            if let Some((i0, k0, u0)) = self.last_system {
                let total = (kernel + user).saturating_sub(k0 + u0);
                let idle_d = idle.saturating_sub(i0);
                if total > 0 {
                    m.system_cpu = Some(total.saturating_sub(idle_d) as f64 / total as f64 * 100.0);
                }
            }
            self.last_system = Some((idle, kernel, user));
        }

        if with_gpu {
            let ours: HashSet<u32> = std::iter::once(own).chain(kids).collect();
            m.gpu = win::gpu_3d(&ours, game_pid);
        }
        m
    }

    #[cfg(not(windows))]
    fn measure(&mut self, _with_gpu: bool) -> Measured {
        Measured::default()
    }
}

#[cfg(windows)]
pub(crate) mod win {
    use nexus_core::diag::gpu_instance_pid;
    use std::collections::HashSet;
    use std::mem::{size_of, zeroed};
    use std::ptr::{null, null_mut};
    use std::time::Duration;
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
        PdhOpenQueryW, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
        PDH_MORE_DATA,
    };
    use windows_sys::Win32::System::ProcessStatus::{
        K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
    };
    use windows_sys::Win32::System::Threading::{
        GetProcessTimes, GetSystemTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_VM_READ,
    };

    fn ft(t: FILETIME) -> u64 {
        ((t.dwHighDateTime as u64) << 32) | t.dwLowDateTime as u64
    }

    /// 프로세스 목록 (번호, 부모 번호, 실행 파일 이름) — 스냅숏만 보고 어떤 프로세스도 열지 않는다
    pub fn snapshot() -> Vec<(u32, u32, String)> {
        let mut out = Vec::new();
        // SAFETY: 스냅숏 핸들은 이 함수 안에서만 쓰고 닫는다. 구조체 크기를 먼저 채운다(API 요구)
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap.is_null() || snap == INVALID_HANDLE_VALUE {
                return out;
            }
            let mut entry: PROCESSENTRY32W = zeroed();
            entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    let len = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    out.push((
                        entry.th32ProcessID,
                        entry.th32ParentProcessID,
                        String::from_utf16_lossy(&entry.szExeFile[..len]),
                    ));
                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
        }
        out
    }

    /// 넥서스 앱·웹뷰 프로세스 하나의 누적 CPU 시간(100ns)과 메모리(작업 집합, 바이트).
    /// 앱 자신과 그 자식에만 쓴다 — 롤 게임 프로세스에는 부르지 않는다
    pub fn process_times_and_memory(pid: u32) -> Option<(u64, usize)> {
        // SAFETY: 연 핸들은 이 함수 안에서 닫는다. 출력 구조체는 0으로 채운 뒤 크기를 넣는다
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
            if handle.is_null() {
                return None;
            }
            let mut created: FILETIME = zeroed();
            let mut exited: FILETIME = zeroed();
            let mut kernel: FILETIME = zeroed();
            let mut user: FILETIME = zeroed();
            let times_ok =
                GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user) != 0;
            let mut counters: PROCESS_MEMORY_COUNTERS = zeroed();
            counters.cb = size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
            let memory_ok = K32GetProcessMemoryInfo(handle, &mut counters, counters.cb) != 0;
            CloseHandle(handle);
            if !times_ok {
                return None;
            }
            let working_set = if memory_ok {
                counters.WorkingSetSize
            } else {
                0
            };
            Some((ft(kernel) + ft(user), working_set))
        }
    }

    /// 컴퓨터 전체 (쉼, 커널, 사용자) 누적 시간 — 커널 시간에 쉼이 포함된다
    pub fn system_times() -> Option<(u64, u64, u64)> {
        // SAFETY: 출력 구조체 세 개만 넘긴다
        unsafe {
            let mut idle: FILETIME = zeroed();
            let mut kernel: FILETIME = zeroed();
            let mut user: FILETIME = zeroed();
            if GetSystemTimes(&mut idle, &mut kernel, &mut user) == 0 {
                return None;
            }
            Some((ft(idle), ft(kernel), ft(user)))
        }
    }

    /// GPU 3D 사용률 (넥서스 앱·웹뷰, 롤 게임, 전체) — 「GPU Engine」 성능 카운터를 1초 간격으로 두 번 읽는다.
    /// 카운터는 프로세스를 열지 않고 운영체제가 모은 값을 읽는다
    pub fn gpu_3d(ours: &HashSet<u32>, game: Option<u32>) -> Option<(f64, f64, f64)> {
        let path: Vec<u16> = "\\GPU Engine(*)\\Utilization Percentage\0"
            .encode_utf16()
            .collect();
        // SAFETY: 질의 핸들은 이 함수 안에서 닫는다. 결과 버퍼는 PDH 가 알려 준 크기로, 8바이트 정렬로 잡는다
        unsafe {
            let mut query: PDH_HQUERY = null_mut();
            if PdhOpenQueryW(null(), 0, &mut query) != 0 {
                return None;
            }
            let result = read_gpu(query, &path, ours, game);
            PdhCloseQuery(query);
            result
        }
    }

    unsafe fn read_gpu(
        query: PDH_HQUERY,
        path: &[u16],
        ours: &HashSet<u32>,
        game: Option<u32>,
    ) -> Option<(f64, f64, f64)> {
        let mut counter: PDH_HCOUNTER = null_mut();
        if PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut counter) != 0 {
            return None;
        }
        // 사용률은 두 번 읽은 차이로 나온다
        PdhCollectQueryData(query);
        std::thread::sleep(Duration::from_secs(1));
        if PdhCollectQueryData(query) != 0 {
            return None;
        }
        let mut size: u32 = 0;
        let mut count: u32 = 0;
        let status = PdhGetFormattedCounterArrayW(
            counter,
            PDH_FMT_DOUBLE,
            &mut size,
            &mut count,
            null_mut(),
        );
        if status != PDH_MORE_DATA || size == 0 {
            return None;
        }
        let mut buffer: Vec<u64> = vec![0; (size as usize).div_ceil(8)];
        let items_ptr = buffer.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W;
        if PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, items_ptr)
            != 0
        {
            return None;
        }
        let items = std::slice::from_raw_parts(items_ptr, count as usize);
        let (mut mine, mut in_game, mut total) = (0.0, 0.0, 0.0);
        for item in items {
            // 0: 올바른 값, 1: 새 값
            if item.FmtValue.CStatus > 1 || item.szName.is_null() {
                continue;
            }
            let mut len = 0;
            while *item.szName.add(len) != 0 {
                len += 1;
            }
            let name = String::from_utf16_lossy(std::slice::from_raw_parts(item.szName, len));
            let Some((pid, is_3d)) = gpu_instance_pid(&name) else {
                continue;
            };
            if !is_3d {
                continue;
            }
            let value = item.FmtValue.Anonymous.doubleValue;
            total += value;
            if ours.contains(&pid) {
                mine += value;
            }
            if Some(pid) == game {
                in_game += value;
            }
        }
        Some((mine, in_game, total))
    }
}
