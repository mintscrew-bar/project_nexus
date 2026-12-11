//! 방송 밴픽 보내기 규칙 — 언제 넥서스(`POST /api/desktop/draft`)로 보낼지.
//! 설계: docs/features/2026-12-07-live-draft-overlay-design.md 「보내는 빈도」.
//!
//! - 바뀌면 바로 보내되 초당 4번을 넘지 않게 묶는다.
//! - 바뀐 게 없어도 밴픽 동안 5초마다 같은 상태를 다시 보내 「살아 있음」을 알린다(서버는 15초 소식 없으면 내림).
//! - 끝난 밴픽(게임 로딩·닷지)은 한 번만 보낸다.
//! - 서버가 「송출 중인 방 없음」이라고 하면 15초에 한 번만 — 내전 참가자 앱이 모두 보내므로.

use crate::draft::{DraftPhase, LiveDraftState};

/// 바뀐 상태 사이 최소 간격(초당 4번)
const MIN_GAP_MS: u64 = 250;
/// 같은 상태 다시 보내기(살아 있음)
const HEARTBEAT_MS: u64 = 5_000;
/// 송출 중인 방이 없을 때 간격
const IDLE_GAP_MS: u64 = 15_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SendDecision {
    /// 지금 보낸다
    Now,
    /// 이만큼(ms) 뒤에 다시 판단한다
    After(u64),
    /// 이 상태는 더 보내지 않는다(다음 변화를 기다린다)
    Never,
}

/// 보낸 시각·남은 시간을 빼고 같은 상태인지(시계만 흐른 건 바뀐 게 아니다)
fn same_content(a: &LiveDraftState, b: &LiveDraftState) -> bool {
    let strip = |d: &LiveDraftState| LiveDraftState {
        sent_at: 0,
        time_left_ms: 0,
        ..d.clone()
    };
    strip(a) == strip(b)
}

fn active(phase: DraftPhase) -> bool {
    matches!(
        phase,
        DraftPhase::Planning | DraftPhase::BanPick | DraftPhase::Finalization
    )
}

/// 지금 상태를 보낼지.
/// `since_last_ms`: 마지막으로 보낸 뒤 지난 시간(보낸 적 없으면 None),
/// `delivered`: 마지막 응답이 「오버레이로 보냄」이었는지(처음엔 true 로 둔다).
pub fn draft_send_decision(
    current: &LiveDraftState,
    last_sent: Option<&LiveDraftState>,
    since_last_ms: Option<u64>,
    delivered: bool,
) -> SendDecision {
    let wait_for = |gap: u64| match since_last_ms {
        Some(since) if since < gap => SendDecision::After(gap - since),
        _ => SendDecision::Now,
    };
    let changed = !last_sent.is_some_and(|last| same_content(last, current));
    if changed {
        return wait_for(if delivered { MIN_GAP_MS } else { IDLE_GAP_MS });
    }
    if !active(current.phase) {
        return SendDecision::Never;
    }
    wait_for(if delivered { HEARTBEAT_MS } else { IDLE_GAP_MS })
}

/// 보낼 사본 — 남은 시간을 지금 기준으로 줄이고 보낸 시각을 지금으로(5초 뒤 다시 보낼 때도 타이머가 맞게)
pub fn fresh_for_send(draft: &LiveDraftState, now_ms: i64) -> LiveDraftState {
    let elapsed = (now_ms - draft.sent_at).max(0);
    LiveDraftState {
        time_left_ms: (draft.time_left_ms - elapsed).max(0),
        sent_at: now_ms,
        ..draft.clone()
    }
}
