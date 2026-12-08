//! 기록 모드 — 트레이 「게임 기록 남기기」를 켜면 롤 클라이언트가 보낸 원본을 줄 단위로 저장한다:
//! 밴픽·게임 결과창(LCU), 게임 중 실시간 데이터(live_recorder). 관전석·참가석에서 한 판씩 받아
//! 정규화 테스트 고정 데이터와 다음 단계 설계에 쓴다.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub struct Recorder {
    enabled: AtomicBool,
    dir: PathBuf,
    file: Mutex<Option<File>>,
}

impl Recorder {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            enabled: AtomicBool::new(false),
            dir,
            file: Mutex::new(None),
        }
    }

    /// 켤 때마다 새 파일로 시작한다
    pub fn set_enabled(&self, on: bool) {
        self.enabled.store(on, Ordering::SeqCst);
        *self.file.lock().unwrap() = None;
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::SeqCst)
    }

    pub fn record(&self, raw: &str) {
        if !self.enabled.load(Ordering::SeqCst) {
            return;
        }
        let mut guard = self.file.lock().unwrap();
        if guard.is_none() {
            let _ = std::fs::create_dir_all(&self.dir);
            let stamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or_default();
            *guard = OpenOptions::new()
                .create(true)
                .append(true)
                .open(self.dir.join(format!("{stamp}.jsonl")))
                .ok();
        }
        if let Some(file) = guard.as_mut() {
            let _ = writeln!(file, "{raw}");
        }
    }
}
