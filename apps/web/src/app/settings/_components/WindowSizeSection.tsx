"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import type { DesktopWindowSizeInfo } from "@/lib/desktop";

/**
 * 설정 「화면 설정」 — 앱 창 크기(0.1.5+). 롤 클라이언트처럼 1024×576 · 1280×720 · 1600×900.
 * 화면 배치는 그대로 두고 통째로 확대·축소된다. 앱이 아니거나 옛 앱이면 그리지 않는다.
 */
export function WindowSizeSection() {
  const { addToast } = useToast();
  const { bridge } = useDesktopBridge();
  const [info, setInfo] = useState<DesktopWindowSizeInfo | null>(null);

  // 앱 본체에 묻는 외부 값 — 비동기 콜백으로만 반영
  useEffect(() => {
    if (!bridge?.windowSize) return;
    let alive = true;
    bridge
      .windowSize()
      .then((next) => {
        if (alive) setInfo(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [bridge]);

  // 0.1.7 부터 창 크기는 하나(1600×900)라 고를 게 없다 — 고를 수 있는 옛 앱(0.1.5·0.1.6)에서만 보인다
  if (!info || info.options.length < 2) return null;

  const choose = async (id: string) => {
    if (!bridge?.windowSetSize) return;
    const before = info;
    setInfo({ ...info, current: id });
    try {
      await bridge.windowSetSize(id);
    } catch {
      setInfo(before);
      addToast("창 크기를 바꾸지 못했습니다.", "error");
    }
  };

  return (
    <div data-window-size>
      <p className="text-sm font-medium text-text-primary">앱 창 크기</p>
      <p className="mt-0.5 break-keep text-xs text-text-muted">
        화면 배치는 그대로, 글자와 그림이 함께 커지고 작아져요. 모니터에
        들어가지 않는 크기는 고를 수 없어요.
      </p>
      <div
        role="radiogroup"
        aria-label="앱 창 크기"
        className="mt-2 grid grid-cols-3 gap-3"
      >
        {info.options.map((option) => {
          const selected = option.id === info.current;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!option.fits}
              title={option.fits ? undefined : "이 화면에는 들어가지 않아요"}
              onClick={() => void choose(option.id)}
              className={`rounded-lg border-2 p-3 text-sm font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
                selected
                  ? "border-accent-primary bg-accent-primary/10 text-accent-primary"
                  : "border-bg-tertiary text-text-secondary hover:border-bg-elevated hover:text-text-primary"
              }`}
            >
              {option.width}×{option.height}
              {option.id === "1280x720" && (
                <span className="ml-1 text-xs font-normal text-text-muted">
                  기본
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
