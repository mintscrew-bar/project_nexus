//! 앱 진단 기록(2026-12-11) — 「앱을 켜고 랭크를 하면 게임이 느려진 느낌」 조사용 계산.

use nexus_core::diag::*;
use std::time::Duration;

#[test]
fn descendants_follow_parent_chain() {
    // 앱(10) → 웹뷰 브라우저(20) → 렌더러(30)·GPU(31), 상관없는 프로그램(40, 부모 1)
    let procs = [(10, 1), (20, 10), (30, 20), (31, 20), (40, 1), (50, 40)];
    let mut d = descendants(10, &procs);
    d.sort();
    assert_eq!(d, vec![20, 30, 31]);
}

#[test]
fn descendants_ignore_cycles() {
    // 번호가 재사용되면 부모 고리가 돌 수 있다 — 멈추지 않고 끝나야 한다
    let procs = [(10, 1), (20, 10), (10, 20)];
    let d = descendants(10, &procs);
    assert_eq!(d, vec![20]);
}

#[test]
fn gpu_instance_names() {
    assert_eq!(
        gpu_instance_pid("pid_1234_luid_0x00000000_0x0000D1B1_phys_0_eng_0_engtype_3D"),
        Some((1234, true))
    );
    assert_eq!(
        gpu_instance_pid("pid_88_luid_0x0_0x1_phys_0_eng_3_engtype_VideoDecode"),
        Some((88, false))
    );
    assert_eq!(gpu_instance_pid("_Total"), None);
    assert_eq!(gpu_instance_pid("pid_x_luid"), None);
}

#[test]
fn cpu_percent_of_one_core() {
    // 10초 동안 CPU 시간 0.5초 → 한 코어의 5%
    assert!((cpu_percent(5_000_000, Duration::from_secs(10)) - 5.0).abs() < 1e-9);
    assert_eq!(cpu_percent(1, Duration::ZERO), 0.0);
}

#[test]
fn sample_every_by_phase() {
    assert_eq!(sample_every(Some("InProgress")), Duration::from_secs(10));
    assert_eq!(sample_every(Some("ChampSelect")), Duration::from_secs(10));
    assert_eq!(sample_every(Some("Lobby")), Duration::from_secs(60));
    assert_eq!(sample_every(None), Duration::from_secs(60));
}
