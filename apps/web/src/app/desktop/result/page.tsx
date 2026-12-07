"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { desktopApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { UserName } from "@/components/cosmetics/UserName";
import { getChampionIconUrl } from "@/app/[game]/tournaments/[id]/lobby/_components/icons";

const fmtDuration = (s?: number | null) =>
  s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : null;
const fmtDamage = (n: number) => `${(n / 1000).toFixed(1)}k`;

/**
 * 데스크톱 앱 게임 종료 결과 (시안 d) — 승리 진영·킬 스코어·MVP·양 팀 스코어보드, 내 줄 강조.
 * 앱 결과창 기준 임시 기록이면 아래에 그렇게 적는다. 브라우저로 열면 첫 화면으로 보낸다.
 */
export default function DesktopResultPage() {
  const router = useRouter();
  const { ready, bridge } = useDesktopBridge();
  const me = useAuthStore((s) => s.user?.id);
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const { data, isLoading } = useQuery({
    queryKey: ["desktop", "last-result"],
    queryFn: desktopApi.lastResult,
    enabled: !!bridge && loggedIn,
    refetchInterval: 15_000,
  });

  useEffect(() => {
    if (ready && !bridge) router.replace("/");
  }, [ready, bridge, router]);
  if (!bridge) return null;

  if (isLoading) return null;
  if (!data) {
    return (
      <div className="px-7 py-10 text-center text-sm text-text-muted">
        최근 30분 안에 끝난 내 경기 결과가 없어요
      </div>
    );
  }

  const r = data.result;
  const blueWon = data.winnerSide === "blue";
  const sideColor = (side: "blue" | "red") =>
    side === "blue" ? "text-[#4f8cff]" : "text-accent-danger";
  const board = (side: "blue" | "red") => {
    const team = r[side];
    const won = data.winnerSide === side;
    return (
      <div className="rounded-2xl bg-bg-tertiary p-[18px]">
        <h3 className="mb-2 flex justify-between text-[13px] font-extrabold">
          <span className={sideColor(side)}>
            {(side === "blue" ? data.blueName : data.redName) ??
              (side === "blue" ? "블루 팀" : "레드 팀")}
            {data.winnerSide ? (won ? " · 승리" : " · 패배") : ""}
          </span>
          {!won && r.ace && side === (blueWon ? "red" : "blue") && (
            <span className="text-[11px] text-text-muted">
              ACE {r.ace.username}
            </span>
          )}
        </h3>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11px] text-text-muted">
              <th className="py-1.5 font-extrabold">선수</th>
              <th className="font-extrabold">KDA</th>
              <th className="font-extrabold">CS</th>
              <th className="font-extrabold">피해량</th>
            </tr>
          </thead>
          <tbody>
            {(team?.players ?? []).map((p: any, i: number) => (
              <tr
                key={p.userId ?? `${side}-${i}`}
                data-result-row
                data-me={p.userId && p.userId === me ? "true" : "false"}
                className={cn(
                  p.userId && p.userId === me && "bg-accent-primary/10",
                )}
              >
                <td className="py-1.5">
                  <span className="flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getChampionIconUrl(p.championName)}
                      alt=""
                      className="h-7 w-7 rounded-md"
                    />
                    <b className="truncate">
                      {p.userId ? (
                        <UserName userId={p.userId}>{p.username}</UserName>
                      ) : (
                        p.username
                      )}
                    </b>
                  </span>
                </td>
                <td className="tabular-nums">
                  {p.kills}/{p.deaths}/{p.assists}
                </td>
                <td className="tabular-nums">{p.cs}</td>
                <td className="tabular-nums">{fmtDamage(p.damage)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-7 py-6">
      <div
        className={cn(
          "flex items-center gap-6 rounded-2xl bg-bg-tertiary p-6",
          blueWon
            ? "bg-gradient-to-r from-[#4f8cff]/25 to-transparent"
            : "bg-gradient-to-r from-accent-danger/20 to-transparent",
        )}
      >
        <div>
          {data.winnerSide && (
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11px] font-extrabold",
                blueWon
                  ? "bg-[#4f8cff]/20 text-[#4f8cff]"
                  : "bg-accent-danger/20 text-accent-danger",
              )}
            >
              승리 ·{" "}
              {blueWon
                ? (data.blueName ?? "블루 팀")
                : (data.redName ?? "레드 팀")}
            </span>
          )}
          <p className="mt-2 text-[30px] font-black tabular-nums">
            {r.blue?.kills ?? 0} : {r.red?.kills ?? 0}
          </p>
          <p className="text-sm text-text-muted">
            {[fmtDuration(r.gameDuration), data.roomName]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {r.mvp && (
          <div
            data-result-mvp
            className="ml-auto flex items-center gap-3.5 rounded-2xl bg-[#f4c430]/10 px-4 py-2.5"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={getChampionIconUrl(r.mvp.championName)}
              alt=""
              className="h-[54px] w-[54px] rounded-xl"
            />
            <div>
              <p className="text-xs font-black tracking-[0.1em] text-[#f4c430]">
                MVP
              </p>
              <p className="text-lg font-black">
                {r.mvp.userId ? (
                  <UserName userId={r.mvp.userId}>{r.mvp.username}</UserName>
                ) : (
                  r.mvp.username
                )}
              </p>
              <p className="text-sm tabular-nums text-text-muted">
                {r.mvp.kills}/{r.mvp.deaths}/{r.mvp.assists} · 피해량{" "}
                {fmtDamage(r.mvp.damage)}
              </p>
            </div>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3.5">
        {board("blue")}
        {board("red")}
      </div>
      {r.provisional && (
        <p className="text-xs text-text-muted">
          롤 결과창 기준 임시 기록 — Riot 기록이 들어오면 공식 전적으로 바뀌어요
        </p>
      )}
    </div>
  );
}
