"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { GAMES } from "@nexus/types";
import { roomApi } from "@/lib/api-client";

const TEAM_MODE: Record<string, string> = {
  AUCTION: "경매",
  SNAKE_DRAFT: "스네이크 드래프트",
  AUTO_BALANCE: "자동 밸런스",
  CAPTAIN_DRAFT: "팀장 드래프트",
};

/** 오늘 모집 중인 내전 — 버튼 없이 줄을 누르면 그 방으로 들어간다 */
export function RecruitingRooms({ count = 3 }: { count?: number }) {
  const { data } = useQuery({
    queryKey: ["desktop", "recruiting-rooms"],
    queryFn: () =>
      roomApi.getRooms({ gameTitle: "LOL", status: "WAITING", limit: 6 }),
    refetchInterval: 30_000,
  });
  const rooms: any[] = (data?.items ?? []).slice(0, count);

  return (
    <section className="rounded-lg bg-bg-tertiary px-4 py-3.5" data-home-rooms>
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-[13px] font-extrabold text-text-secondary">
          모집 중 내전
        </h2>
        <Link
          href="/lol/tournaments"
          className="text-xs font-bold text-accent-primary"
        >
          전체 보기 →
        </Link>
      </div>
      {rooms.length === 0 ? (
        <p className="py-3 text-[13px] text-text-muted">
          지금 모집 중인 내전이 없어요
        </p>
      ) : (
        rooms.map((room) => (
          <Link
            key={room.id}
            href={`/${GAMES[(room.gameTitle ?? "LOL") as "LOL" | "PUBG"].slug}/tournaments/${room.id}/lobby`}
            className="group -mx-2 flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-bg-elevated"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-text-primary">
                {room.name}
              </p>
              <p className="whitespace-nowrap text-xs text-text-muted">
                {TEAM_MODE[room.teamMode] ?? room.teamMode}
                {room.hostName ? ` · 방장 ${room.hostName}` : ""}
              </p>
            </div>
            <span className="whitespace-nowrap text-[13px] font-extrabold tabular-nums text-text-primary">
              {room.currentPlayers ?? room.participants?.length ?? 0}/
              {room.maxParticipants}
            </span>
            <span className="whitespace-nowrap rounded-md bg-bg-elevated px-2.5 py-1 text-xs font-extrabold text-text-primary transition-colors group-hover:bg-accent-primary group-hover:text-white">
              입장
            </span>
          </Link>
        ))
      )}
    </section>
  );
}
