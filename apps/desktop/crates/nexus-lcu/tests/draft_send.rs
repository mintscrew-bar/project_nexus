//! 방송 밴픽 보내기 규칙 — 언제 넥서스로 보낼지(앱 본체 draft_sender 가 따른다)
use nexus_lcu::*;

fn draft(
    phase: DraftPhase,
    intent: Option<u32>,
    sent_at: i64,
    time_left_ms: i64,
) -> LiveDraftState {
    LiveDraftState {
        phase,
        time_left_ms,
        sent_at,
        acting_side: Some(Side::Blue),
        acting_type: Some(ActionType::Pick),
        blue: LiveDraftSide {
            bans: vec![None; 5],
            players: vec![LiveDraftPlayer {
                cell_id: 0,
                puuid: Some("p".into()),
                game_name: Some("하루".into()),
                tag_line: Some("KR1".into()),
                position: None,
                champion_id: None,
                intent_id: intent,
                is_acting: true,
            }],
        },
        red: LiveDraftSide {
            bans: vec![None; 5],
            players: vec![],
        },
    }
}

#[test]
fn first_draft_goes_now() {
    let d = draft(DraftPhase::BanPick, None, 0, 30_000);
    assert_eq!(draft_send_decision(&d, None, None, true), SendDecision::Now);
}

#[test]
fn change_goes_now_but_at_most_four_per_second() {
    let a = draft(DraftPhase::BanPick, None, 0, 30_000);
    let b = draft(DraftPhase::BanPick, Some(157), 100, 29_900);
    assert_eq!(
        draft_send_decision(&b, Some(&a), Some(400), true),
        SendDecision::Now
    );
    // 방금(100ms 전) 보냈으면 남은 150ms 뒤에
    assert_eq!(
        draft_send_decision(&b, Some(&a), Some(100), true),
        SendDecision::After(150)
    );
}

#[test]
fn same_content_only_heartbeats_every_five_seconds() {
    let a = draft(DraftPhase::BanPick, None, 0, 30_000);
    // 보낸 시각·남은 시간만 다른 건 같은 상태
    let same = draft(DraftPhase::BanPick, None, 2_000, 28_000);
    assert_eq!(
        draft_send_decision(&same, Some(&a), Some(2_000), true),
        SendDecision::After(3_000)
    );
    assert_eq!(
        draft_send_decision(&same, Some(&a), Some(5_000), true),
        SendDecision::Now
    );
}

#[test]
fn finished_draft_is_sent_once_then_never_again() {
    let a = draft(DraftPhase::BanPick, None, 0, 30_000);
    let starting = draft(DraftPhase::GameStarting, None, 0, 30_000);
    assert_eq!(
        draft_send_decision(&starting, Some(&a), Some(1_000), true),
        SendDecision::Now
    );
    assert_eq!(
        draft_send_decision(&starting, Some(&starting), Some(60_000), true),
        SendDecision::Never
    );
    let ended = draft(DraftPhase::Ended, None, 0, 0);
    assert_eq!(
        draft_send_decision(&ended, Some(&ended), Some(60_000), true),
        SendDecision::Never
    );
}

#[test]
fn not_streaming_backs_off_to_fifteen_seconds() {
    // 서버가 「송출 중인 방 없음」이라고 했으면 바뀌어도 15초에 한 번만(참가자 10명 앱이 모두 보내므로)
    let a = draft(DraftPhase::BanPick, None, 0, 30_000);
    let b = draft(DraftPhase::BanPick, Some(157), 100, 29_900);
    assert_eq!(
        draft_send_decision(&b, Some(&a), Some(1_000), false),
        SendDecision::After(14_000)
    );
    assert_eq!(
        draft_send_decision(&b, Some(&a), Some(15_000), false),
        SendDecision::Now
    );
}

#[test]
fn fresh_for_send_moves_timer_to_now() {
    let d = draft(DraftPhase::BanPick, None, 1_000, 30_000);
    let out = fresh_for_send(&d, 6_000);
    assert_eq!((out.sent_at, out.time_left_ms), (6_000, 25_000));
    // 0 아래로는 내려가지 않는다
    assert_eq!(fresh_for_send(&d, 99_000).time_left_ms, 0);
}
