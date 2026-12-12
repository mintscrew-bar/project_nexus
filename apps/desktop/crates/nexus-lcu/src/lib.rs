//! 롤 클라이언트(LCU) 읽기 — 순수 로직만. 네트워크·프로세스 조회는 앱(src-tauri)이 한다.
//!
//! - [`credentials`]: 프로세스 인자·lockfile 에서 포트·비밀번호 얻기, 재접속 때마다 새로 읽기
//! - [`wamp`]: LCU 웹소켓(WAMP) 메시지 해석·구독 메시지
//! - [`draft`]: 챔피언 선택 세션 → 넥서스 형식(`LiveDraftState`, 3단계 문서의 TS 형식과 같음)
//! - [`draft_send`]: 밴픽을 넥서스로 언제 보낼지(바뀌면 초당 4번까지, 밴픽 동안 5초마다)
//! - [`live`]: 게임 중 실시간 데이터(liveclientdata) → 넥서스 경기 중 형식(방송 경기 중 오버레이)
//! - [`state`]: 이벤트를 받아 쌓는 현재 상태(연결·게임 흐름·사설방 여부·밴픽)
//!
//! **읽기만 한다.** 픽·밴·수락 같은 클라이언트 조작 요청은 이 크레이트에도 앱에도 없다.

pub mod credentials;
pub mod draft;
pub mod draft_send;
pub mod eog;
pub mod live;
pub mod state;
pub mod wamp;

pub use credentials::{
    parse_cmdline, parse_lockfile, CredentialSource, LcuCredentials, Reconnector,
};
pub use draft::{
    normalize_session, ActionType, DraftPhase, LiveDraftPlayer, LiveDraftSide, LiveDraftState, Side,
};
pub use draft_send::{draft_for_send, draft_send_decision, fresh_for_send, SendDecision};
pub use eog::{normalize_eog, EogPlayer, EogResult, EogTeam};
pub use live::{normalize_live, LiveBuff, LiveGameState, LivePlayer, LiveTeam};
pub use state::{LcuConnection, LcuState};
pub use wamp::{parse_wamp_message, subscribe_messages, WampEvent};
