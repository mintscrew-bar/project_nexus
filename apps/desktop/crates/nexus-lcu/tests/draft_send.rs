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

/// 밴픽 도중 롤 클라이언트 첫 화면으로 나가거나 클라이언트를 끄면 사설방 표시가 같은 순간 꺼진다.
/// 그래도 보내던 밴픽의 「끝남」은 한 번 보내야 오버레이가 멈춘 밴픽을 15초 동안 띄우지 않는다(이름은 뺀다).
#[test]
fn ended_is_sent_even_when_custom_turns_off_at_the_same_time() {
    let mut s = LcuState {
        is_custom: true,
        draft: Some(draft(DraftPhase::BanPick, None, 0, 30_000)),
        ..Default::default()
    };
    let last = draft_for_send(&s, None).expect("사설방 밴픽은 보낸다");
    s.apply(WampEvent::GameflowPhase("None".into()), 1);
    assert!(!s.is_custom);
    let ended = draft_for_send(&s, Some(&last)).expect("끝남은 보낸다");
    assert_eq!(ended.phase, DraftPhase::Ended);
    assert_eq!(ended.blue.players[0].game_name, None);
    // 끝남을 보낸 뒤엔 더 보내지 않는다
    assert_eq!(draft_for_send(&s, Some(&ended)), None);
}

/// 랭크 밴픽은 진행 중이든 끝났든 보내지 않는다(보내던 게 없으면)
#[test]
fn non_custom_draft_is_never_sent() {
    let mut s = LcuState {
        draft: Some(draft(DraftPhase::BanPick, None, 0, 30_000)),
        ..Default::default()
    };
    assert_eq!(draft_for_send(&s, None), None);
    s.apply(WampEvent::GameflowPhase("Lobby".into()), 1);
    assert_eq!(draft_for_send(&s, None), None);
}
