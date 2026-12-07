"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { isUserBusy, shouldAutoRoute } from "./auto-route";

const RESULT_PATH = "/desktop/result";

/**
 * 게임이 끝나면 결과 화면으로 — 입력 중이면 넘기지 않고 알림(notice)만 켠다.
 * 돌려준 notice 가 true 면 제목 표시줄 아래에 「게임 결과 보기」를 띄운다.
 */
export function useDesktopAutoRoute() {
  const router = useRouter();
  const { status } = useDesktopBridge();
  const prevPhase = useRef<string | null>(null);
  const [notice, setNotice] = useState(false);
  const phase = status?.phase ?? null;

  useEffect(() => {
    const decision = shouldAutoRoute(
      phase,
      prevPhase.current,
      isUserBusy(document),
    );
    prevPhase.current = phase;
    if (decision === "route") router.push(RESULT_PATH);
    // 알림은 외부 상태(롤 단계) 변화에 따른 것 — 다음 틱에 반영
    else if (decision === "notify") queueMicrotask(() => setNotice(true));
  }, [phase, router]);

  return {
    notice,
    open: () => {
      setNotice(false);
      router.push(RESULT_PATH);
    },
    dismiss: () => setNotice(false),
  };
}
