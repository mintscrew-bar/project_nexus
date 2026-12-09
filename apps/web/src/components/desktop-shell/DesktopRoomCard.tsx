"use client";

import { cn } from "@/lib/utils";
import { getRoomEntry, roomModeLabel } from "@/components/domain/room-entry";

interface DesktopRoomCardProps {
  room: any;
  currentUserId?: string;
  /** 사이트 방 카드와 같은 들어가기 동작 */
  onClick: () => void;
  /** 놓이는 자리에 맞춘 바탕 — 같은 색 블록 안(앱 홈)에선 한 단계 다르게 */
  className?: string;
}

const STATUS_TEXT: Record<string, string> = {
  WAITING: "대기 중",
  TEAM_SELECTION: "팀 구성 중",
  DRAFT: "드래프트 중",
  DRAFT_COMPLETED: "드래프트 완료",
  ROLE_SELECTION: "역할 선택 중",
  IN_PROGRESS: "경기 진행 중",
  COMPLETED: "끝남",
};

function Pill({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-extrabold",
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * 데스크톱 앱 내전 탭 방 카드 — 버튼 없이 카드를 누르면 들어간다(참가·관전·돌아가기).
 * 들어갈 수 없는 방(진행 중인 남의 방)은 눌리지 않는다 — 사이트 카드와 같은 규칙(room-entry).
 */
export function DesktopRoomCard({
  room,
  currentUserId,
  onClick,
  className,
}: DesktopRoomCardProps) {
  const { currentPlayers, isFull, canEnter, enterAs, occupancy } = getRoomEntry(
    room,
    currentUserId,
  );
  const mine = enterAs === "return";

  return (
    <div
      data-desktop-room-card
      data-enterable={canEnter ? "true" : "false"}
      role={canEnter ? "link" : undefined}
      tabIndex={canEnter ? 0 : undefined}
      onClick={canEnter ? onClick : undefined}
      onKeyDown={(e) => {
        if (canEnter && (e.key === "Enter" || e.key === " ")) onClick();
      }}
      className={cn(
        "group relative overflow-hidden rounded-2xl bg-bg-tertiary px-4 py-3.5 transition-colors",
        mine &&
          "bg-gradient-to-r from-accent-primary/20 via-accent-primary/5 to-transparent",
        canEnter ? "cursor-pointer hover:bg-bg-elevated" : "opacity-75",
        className,
      )}
    >
      <div className="flex flex-wrap gap-1.5">
        {mine && (
          <Pill className="bg-accent-success/15 text-accent-success">
            ● 참가 중
          </Pill>
        )}
        {room.streamerMode && (
          <Pill className="bg-accent-danger/15 text-accent-danger">
            ● 스트리머 모드
          </Pill>
        )}
        {room.hostLive && (
          <Pill className="bg-[#00ffa3]/15 text-[#00ffa3]">방송 중</Pill>
        )}
        {room.isPrivate && (
          <Pill className="bg-bg-elevated text-text-secondary">비공개</Pill>
        )}
        {room.discordGuildId && (
          <Pill className="bg-[#5865F2]/20 text-[#8ea1ff]">Discord</Pill>
        )}
        <Pill className="bg-bg-elevated text-text-primary">
          {roomModeLabel(room.teamMode)}
        </Pill>
      </div>
      <p className="mt-2 truncate text-[15px] font-black text-text-primary">
        {room.name}
      </p>
      <p className="mt-0.5 truncate text-xs text-text-secondary">
        {room.hostName ?? room.host?.username ?? ""}
      </p>
      <div className="mb-2 mt-3 h-1.5 overflow-hidden rounded-full bg-bg-elevated">
        <div
          className="h-full bg-accent-primary"
          style={{ width: `${occupancy}%` }}
        />
      </div>
      <div className="flex items-center gap-2 text-xs text-text-muted">
        <b className="text-text-primary">
          {currentPlayers}/{room.maxParticipants}
        </b>
        <span className="whitespace-nowrap">
          {STATUS_TEXT[room.status] ?? room.status}
        </span>
        {/* 오른쪽 아래 안내 — 꽉 찬 방은 관전, 그 밖엔 마우스를 올리면 「들어가기 →」 */}
        {enterAs === "watch" && isFull ? (
          <span className="ml-auto whitespace-nowrap">관전으로 들어가요</span>
        ) : canEnter ? (
          <span className="ml-auto whitespace-nowrap font-extrabold text-accent-primary opacity-0 transition-opacity group-hover:opacity-100">
            들어가기 →
          </span>
        ) : null}
      </div>
    </div>
  );
}
