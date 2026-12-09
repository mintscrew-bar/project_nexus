"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { GAMES } from "@nexus/types";
import { cn } from "@/lib/utils";
import { desktopApi, roomApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { roomStatusLabel } from "./room-progress";

const TEAM_MODE: Record<string, string> = {
  AUCTION: "경매",
  SNAKE_DRAFT: "스네이크",
  AUTO_BALANCE: "자동 밸런스",
  CAPTAIN_DRAFT: "팀장 드래프트",
  FREE_SELECT: "자유 팀 선택",
};

const lobbyHref = (room: { id: string; gameTitle?: string | null }) =>
  `/${GAMES[(room.gameTitle ?? "LOL") as "LOL" | "PUBG"].slug}/tournaments/${room.id}/lobby`;

/** 자리 막대 — 10칸이 넘으면 비율 막대로 */
function Seats({ current, max }: { current: number; max: number }) {
  if (max > 12) {
    return (
      <div className="h-[5px] rounded-sm bg-bg-elevated">
        <div
          className="h-full rounded-sm bg-accent-primary"
          style={{ width: `${Math.min(100, (current / max) * 100)}%` }}
        />
      </div>
    );
  }
  return (
    <div className="flex gap-[3px]">
      {Array.from({ length: max }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-[5px] flex-1 rounded-sm",
            i < current ? "bg-accent-primary" : "bg-bg-elevated",
          )}
        />
      ))}
    </div>
  );
}

/**
 * 앱 홈 「들어갈 수 있는 내전」(시안 M2 오른쪽 위) — 방 카드 두 장.
 * 참가 중인 방이 있으면 첫 카드가 그 방(방으로 가기), 나머지는 자리가 남은 모집 방.
 */
export function RoomCardsBlock() {
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const { data: home } = useQuery({
    queryKey: ["desktop", "home"],
    queryFn: desktopApi.home,
    enabled: loggedIn,
    refetchInterval: 30_000,
  });
  const { data } = useQuery({
    queryKey: ["desktop", "recruiting-rooms"],
    queryFn: () =>
      roomApi.getRooms({ gameTitle: "LOL", status: "WAITING", limit: 6 }),
    refetchInterval: 30_000,
  });
  const active = home?.activeRoom ?? null;
  const open = ((data?.items ?? []) as any[]).filter(
    (r) => r.id !== active?.id,
  );
  const cards = [
    ...(active ? [{ ...active, mine: true }] : []),
    ...open.map((r) => ({ ...r, mine: false })),
  ].slice(0, 2);

  return (
    <section
      data-home-rooms
      className="flex h-[236px] shrink-0 flex-col rounded-lg bg-bg-tertiary px-4 py-3.5"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[13px] font-extrabold text-text-secondary">
          들어갈 수 있는 내전
        </h2>
        <div className="flex items-center gap-3">
          <Link
            href="/lol/tournaments"
            className="rounded-md bg-bg-elevated px-3 py-1.5 text-xs font-bold text-text-primary hover:bg-bg-secondary"
          >
            방 만들기
          </Link>
          <Link
            href="/lol/tournaments"
            className="text-xs font-bold text-accent-primary"
          >
            전체 →
          </Link>
        </div>
      </div>
      {cards.length === 0 ? (
        <p className="py-2 text-[13px] text-text-muted">
          지금 모집 중인 내전이 없어요. 방을 열어 친구를 불러 보세요.
        </p>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-3">
          {cards.map((room) => {
            const current =
              room.currentPlayers ?? room.participants?.length ?? 0;
            return (
              <Link
                key={room.id}
                href={lobbyHref(room)}
                className="group flex min-w-0 flex-col gap-2 rounded-md bg-bg-secondary p-3.5 transition-colors hover:bg-bg-elevated"
              >
                <div className="flex items-center justify-between gap-2">
                  <b className="truncate text-sm text-text-primary">
                    {room.name}
                  </b>
                  {room.mine ? (
                    <span className="whitespace-nowrap rounded-sm bg-accent-success/15 px-1.5 py-0.5 text-[10px] font-extrabold text-accent-success">
                      참가 중 · {roomStatusLabel(room.status)}
                    </span>
                  ) : room.streamerMode ? (
                    <span className="whitespace-nowrap rounded-sm bg-accent-danger/15 px-1.5 py-0.5 text-[10px] font-extrabold text-accent-danger">
                      방송 중
                    </span>
                  ) : null}
                </div>
                <span className="truncate text-xs text-text-muted">
                  {TEAM_MODE[room.teamMode] ?? room.teamMode}
                  {room.hostName ? ` · 방장 ${room.hostName}` : ""}
                </span>
                <Seats current={current} max={room.maxParticipants} />
                <div className="mt-auto flex items-center justify-between">
                  <span className="text-sm font-extrabold tabular-nums text-text-primary">
                    {current}/{room.maxParticipants}명
                  </span>
                  <span className="rounded-md bg-accent-primary px-3 py-1.5 text-xs font-extrabold text-white">
                    {room.mine ? "방으로 가기" : "입장"}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
