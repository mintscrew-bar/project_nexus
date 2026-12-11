//! 앱 진단 기록(2026-12-11) — 「앱을 켜고 랭크를 하면 게임이 느려진 느낌」 조사용 계산.
//! 실제 측정(윈도우 API)은 앱(src-tauri/src/diag.rs)이 하고, 여기는 리눅스에서 시험할 수 있는 계산만.

use std::collections::{HashMap, HashSet};
use std::time::Duration;

/// 롤 밴픽·게임 단계 — 이때는 촘촘히 잰다
const ACTIVE_PHASES: [&str; 4] = ["ChampSelect", "GameStart", "InProgress", "Reconnect"];

/// 다음 측정까지 — 밴픽·게임 중 10초, 그 밖에는 1분
pub fn sample_every(phase: Option<&str>) -> Duration {
    match phase {
        Some(p) if ACTIVE_PHASES.contains(&p) => Duration::from_secs(10),
        _ => Duration::from_secs(60),
    }
}

/// `root` 아래 자식·손자 프로세스 번호(root 는 빼고). `procs` 는 (번호, 부모 번호).
/// 앱 → 웹뷰 브라우저 → 렌더러·GPU 처럼 이어진다. 번호 재사용으로 고리가 생겨도 멈춘다.
pub fn descendants(root: u32, procs: &[(u32, u32)]) -> Vec<u32> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    for &(pid, ppid) in procs {
        if pid != ppid {
            children.entry(ppid).or_default().push(pid);
        }
    }
    let mut seen: HashSet<u32> = HashSet::from([root]);
    let mut out = Vec::new();
    let mut stack = vec![root];
    while let Some(p) = stack.pop() {
        for &c in children.get(&p).map(Vec::as_slice).unwrap_or(&[]) {
            if seen.insert(c) {
                out.push(c);
                stack.push(c);
            }
        }
    }
    out
}

/// 「GPU Engine」 성능 카운터 인스턴스 이름 → (프로세스 번호, 3D 엔진인지).
/// 예: `pid_1234_luid_0x0_0xD1B1_phys_0_eng_0_engtype_3D`
pub fn gpu_instance_pid(name: &str) -> Option<(u32, bool)> {
    let rest = name.strip_prefix("pid_")?;
    let pid = rest.split('_').next()?.parse().ok()?;
    Some((pid, name.ends_with("engtype_3D")))
}

/// 프로세스 CPU 시간(100ns 단위) 증가량 → 한 코어 기준 사용률(%)
pub fn cpu_percent(delta_100ns: u64, elapsed: Duration) -> f64 {
    let elapsed_100ns = elapsed.as_nanos() as f64 / 100.0;
    if elapsed_100ns <= 0.0 {
        return 0.0;
    }
    delta_100ns as f64 / elapsed_100ns * 100.0
}
