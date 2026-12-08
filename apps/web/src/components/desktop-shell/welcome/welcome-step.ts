/**
 * 앱 첫 실행 안내(시안 L2) 단계 — 1 디스코드 로그인 → 2 라이엇 계정 연결 → 3 롤 클라이언트 확인.
 * 이미 쓰던 사람(로그인돼 있고 라이엇 계정도 있음)은 안내 없이 바로 홈.
 */
export type WelcomeStep = 1 | 2 | 3 | null;

export function welcomeStep(input: {
  authLoading: boolean;
  authenticated: boolean;
  /** 로그인 화면·약관 동의 등 로그인 흐름 페이지 — 그 화면을 가리지 않는다 */
  onAuthPage: boolean;
  /** 라이엇 계정 목록을 받았는지(받기 전엔 단계를 정하지 않는다) */
  accountsLoaded: boolean;
  accountCount: number;
  /** 이 사용자가 안내를 끝냈는지(이 PC 에 저장) */
  done: boolean;
  /** 이번에 안내를 거쳐 들어왔는지 — 로그인 전에 1단계를 봤으면 3단계까지 보여 준다 */
  inFlow: boolean;
  /** 2단계에서 「나중에」를 눌렀는지 */
  riotLater: boolean;
}): WelcomeStep {
  if (input.authLoading || input.onAuthPage) return null;
  if (!input.authenticated) return 1;
  if (input.done || !input.accountsLoaded) return null;
  if (input.accountCount === 0 && !input.riotLater) return 2;
  // 계정이 이미 있던 사람이 새 PC 에서 로그인만 한 경우가 아니면(안내를 거쳐 왔으면) 롤 연결 확인까지
  if (input.inFlow || input.accountCount === 0) return 3;
  return null;
}
