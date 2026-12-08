import { getDesktopBridge } from "@/lib/desktop";

/**
 * 앱 본창의 기본(윈도우) 테두리 — 한 곳에서만 정한다.
 *
 * 예전엔 앱 틀(DesktopShell)이 붙을 때 「끄기」, 떨어질 때 「켜기」를 바로 보냈다. 화면 구조가 바뀌며
 * 앱 틀이 떨어졌다 다시 붙으면 「켜기」·「끄기」가 거의 동시에 나가는데, 앱 쪽에서 둘의 도착 순서가
 * 보장되지 않아 「켜기」가 나중에 처리되면 앱 틀 위에 윈도우 제목 표시줄이 한 겹 더 남았다(2026-12-08 실기).
 * 이제 원하는 상태를 모아 한 박자 뒤 최종값만 보내고, 조금 뒤 같은 값을 한 번 더 보낸다.
 */
const owners = { appFrame: 0, nativeFrame: 0 };
let timers: ReturnType<typeof setTimeout>[] = [];

function desired(): boolean {
  // 앱 틀 없는 화면(방송 오버레이 등)이 있으면 기본 테두리, 앱 틀이 있으면 숨김
  if (owners.nativeFrame > 0) return true;
  return owners.appFrame === 0;
}

function schedule() {
  timers.forEach(clearTimeout);
  const send = () => void getDesktopBridge()?.windowSetNativeFrame(desired());
  // 같은 렌더에서 떨어졌다 붙는 경우를 한 번에 — 최종값만, 그리고 늦게 도착한 반대 요청을 덮도록 다시
  timers = [setTimeout(send, 0), setTimeout(send, 400), setTimeout(send, 1500)];
}

/** 앱 틀을 그리는 동안 — 기본 테두리를 숨긴다. 돌려받은 함수로 놓는다 */
export function holdAppFrame(): () => void {
  owners.appFrame += 1;
  schedule();
  return () => {
    owners.appFrame -= 1;
    schedule();
  };
}

/** 앱 틀 없는 화면(방송 오버레이·방송 조작)을 보이는 동안 — 기본 테두리를 보인다 */
export function holdNativeFrame(): () => void {
  owners.nativeFrame += 1;
  schedule();
  return () => {
    owners.nativeFrame -= 1;
    schedule();
  };
}
