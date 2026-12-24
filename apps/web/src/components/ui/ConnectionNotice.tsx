import { cn } from "@/lib/utils";

interface ConnectionNoticeProps {
  /** 보여 줄 문구. 기본은 "다시 연결하는 중" */
  message?: string;
  /** 오른쪽 단추(예: 다시 시도). 없으면 문구만 */
  actionLabel?: string;
  onAction?: () => void;
  /** 화면 위쪽 가운데에 띄운다 — 본문 배치를 건드리기 어려운 화면용 */
  floating?: boolean;
  className?: string;
}

/**
 * 연결이 끊겼거나 한 번 실패했을 때 화면을 통째로 바꾸지 않고 알리는 얇은 띠.
 *
 * 예전에는 로비·대진표가 연결 오류 한 번에 전체 화면을 오류·스피너로 바꿨다. 배포 재시작
 * 때 로비 전원이 "로비 입장 실패"를 봤고, 대진표에서는 입력 중이던 결과 창이 닫혔다
 * (2026-12 전수 점검 M-W5, M-W6). 대부분 몇 초 안에 저절로 복구되므로 내용은 그대로 두고
 * 이 띠만 보여 준다.
 */
export function ConnectionNotice({
  message = "연결이 끊겨 다시 연결하는 중입니다…",
  actionLabel,
  onAction,
  floating = false,
  className,
}: ConnectionNoticeProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center justify-between gap-3 rounded-lg bg-accent-warning/15 px-3 py-2 text-sm text-accent-warning",
        floating
          ? "fixed left-1/2 top-3 z-50 w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 bg-bg-elevated shadow-lg"
          : "mb-3 w-full",
        className,
      )}
    >
      <span className="break-keep">{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="shrink-0 whitespace-nowrap rounded-md bg-accent-warning/20 px-2.5 py-1 text-xs font-medium hover:bg-accent-warning/30"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
