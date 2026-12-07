"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { eogAutoRoute, isUserBusy } from "./auto-route";

const RESULT_PATH = "/desktop/result";

/**
 * 사설방 게임이 끝나 결과창이 오면 결과 화면으로 — 입력 중이면 넘기지 않고 알림(notice)만 켠다.
 * 돌려준 notice 가 true 면 제목 표시줄 아래에 「게임 결과 보기」를 띄운다.
 */
export function useDesktopAutoRoute() {
  const router = useRouter();
  const { status } = useDesktopBridge();
  // undefined = 아직 못 봄(첫 관찰은 기준값으로만 쓴다)
  const prevEog = useRef<number | null | undefined>(undefined);
  const [notice, setNotice] = useState(false);
  const eogId = status ? (status.lastEogGameId ?? null) : undefined;

  useEffect(() => {
    if (eogId === undefined) return;
    const decision = eogAutoRoute(prevEog.current, eogId, isUserBusy(document));
    prevEog.current = eogId;
    if (decision === "route") router.push(RESULT_PATH);
    // 알림은 외부 상태(결과창 도착) 변화에 따른 것 — 다음 틱에 반영
    else if (decision === "notify") queueMicrotask(() => setNotice(true));
  }, [eogId, router]);

  return {
    notice,
    open: () => {
      setNotice(false);
      router.push(RESULT_PATH);
    },
    dismiss: () => setNotice(false),
  };
}
