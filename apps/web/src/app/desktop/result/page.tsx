"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { desktopApi, statsApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";
import { UserName } from "@/components/cosmetics/UserName";
import { TeamGoldChart } from "@/components/matches/internal-match/TeamGoldChart";
import {
  getItemIcon,
  getSummonerSpellIcon,
} from "@/components/matches/match-utils";
import { getChampionIconUrl } from "@/app/[game]/tournaments/[id]/lobby/_components/icons";
import { StatsTable } from "@/components/desktop-shell/result/StatsTable";
import {
  compareRows,
  kdaRatio,
  kFmt,
  multiKillLabel,
  orDash,
  teamSum,
} from "@/lib/match-result-stats";

const BLUE = "#4f8cff";
const RED = "#ef4b5b";
const fmtDuration = (s?: number | null) =>
  s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : null;

/**
 * 데스크톱 앱 게임 종료 결과 — 승리 진영·킬 스코어·MVP, 팀 비교(오브젝트는 있을 때만),
 * Riot 기록이면 골드 그래프, 양 팀 전체 스코어보드(레벨·주문·KDA·피해량·받은 피해·골드·CS·시야·아이템).
 * 앱 결과창 기준 임시 기록이면 아래에 그렇게 적는다. 브라우저로 열면 첫 화면으로 보낸다.
 */
export default function DesktopResultPage() {
  const router = useRouter();
  const { ready, bridge } = useDesktopBridge();
  const me = useAuthStore((s) => s.user?.id);
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  // 스코어보드 ↔ 통계(롤 결과창 통계 탭과 같은 표)
  const [tab, setTab] = useState<"board" | "stats">("board");
  const { data, isLoading } = useQuery({
    queryKey: ["desktop", "last-result"],
    queryFn: desktopApi.lastResult,
    enabled: !!bridge && loggedIn,
    refetchInterval: 15_000,
  });
  const riotMatchId: string | null = data?.result?.riotMatchId ?? null;
  const { data: timeline } = useQuery({
    queryKey: ["desktop", "result-timeline", riotMatchId],
    queryFn: () => statsApi.getMatchTimeline(riotMatchId!),
    enabled: !!riotMatchId,
    staleTime: Infinity,
    retry: false,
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
  const blueName = data.blueName ?? "블루 팀";
  const redName = data.redName ?? "레드 팀";
  const minutes = r.gameDuration ? r.gameDuration / 60 : null;
  const all = [...(r.blue?.players ?? []), ...(r.red?.players ?? [])];
  const maxDamage = Math.max(1, ...all.map((p: any) => p.damage ?? 0));
  const summary = compareRows([
    ["킬", r.blue?.kills, r.red?.kills],
    ["골드", r.blue?.gold, r.red?.gold, kFmt],
    ["포탑", r.blue?.towers, r.red?.towers],
    ["드래곤", r.blue?.dragons, r.red?.dragons],
    ["바론", r.blue?.barons, r.red?.barons],
    ["전령", r.blue?.heralds, r.red?.heralds],
    [
      "피해량",
      teamSum(r.blue?.players, "damage"),
      teamSum(r.red?.players, "damage"),
      kFmt,
    ],
    [
      "시야 점수",
      teamSum(r.blue?.players, "visionScore"),
      teamSum(r.red?.players, "visionScore"),
    ],
  ]);

  const board = (side: "blue" | "red") => {
    const team = r[side];
    const won = data.winnerSide === side;
    const color = side === "blue" ? BLUE : RED;
    return (
      <section className="overflow-hidden rounded-2xl bg-bg-tertiary">
        <h3 className="flex items-center gap-2 px-4 pb-1 pt-3.5 text-[13px] font-extrabold">
          <span style={{ color }}>{side === "blue" ? blueName : redName}</span>
          {data.winnerSide && (
            <span className="text-text-muted">{won ? "승리" : "패배"}</span>
          )}
          {!won && r.ace && side === (blueWon ? "red" : "blue") && (
            <span className="ml-auto text-[11px] text-text-muted">
              ACE {r.ace.username}
            </span>
          )}
        </h3>
        {/* 두 팀 표의 열이 같은 자리에 오게 너비 고정 */}
        <table className="w-full table-fixed text-[13px]">
          <colgroup>
            <col className="w-[250px]" />
            <col className="w-[84px]" />
            <col className="w-[132px]" />
            <col className="w-[92px]" />
            <col className="w-[72px]" />
            <col className="w-[84px]" />
            <col className="w-[112px]" />
            <col />
          </colgroup>
          <thead>
            <tr className="text-left text-[11px] text-text-muted">
              <th className="py-1.5 pl-4 font-extrabold">챔피언 · 선수</th>
              <th className="font-extrabold">KDA</th>
              <th className="font-extrabold">피해량</th>
              <th className="font-extrabold">받은 피해</th>
              <th className="font-extrabold">골드</th>
              <th className="font-extrabold">CS</th>
              <th className="font-extrabold">시야</th>
              <th className="pr-4 font-extrabold">아이템</th>
            </tr>
          </thead>
          <tbody>
            {(team?.players ?? []).map((p: any, i: number) => {
              const mine = !!p.userId && p.userId === me;
              const multi = multiKillLabel(p.largestMultiKill);
              const items: number[] = Array.isArray(p.items)
                ? p.items.slice(0, 7)
                : [];
              return (
                <tr
                  key={p.userId ?? `${side}-${i}`}
                  data-result-row
                  data-me={mine ? "true" : "false"}
                  className={cn(
                    "border-t border-white/5",
                    mine && "bg-accent-primary/10",
                  )}
                >
                  {/* 챔피언(레벨) · 주문 · 이름(멀티킬) */}
                  <td className="py-2 pl-4">
                    <span className="flex items-center gap-2">
                      <span className="relative shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={getChampionIconUrl(p.championName)}
                          alt=""
                          className="h-9 w-9 rounded-lg"
                        />
                        {p.championLevel != null && (
                          <span
                            data-champ-level
                            className="absolute -bottom-1 -right-1 rounded bg-bg-primary px-1 text-[10px] font-black leading-4 tabular-nums"
                          >
                            {p.championLevel}
                          </span>
                        )}
                      </span>
                      {Array.isArray(p.spells) && p.spells.length > 0 && (
                        <span className="flex shrink-0 flex-col gap-0.5">
                          {p.spells.slice(0, 2).map((s: number, j: number) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={j}
                              src={getSummonerSpellIcon(s)}
                              alt=""
                              className="h-[17px] w-[17px] rounded"
                            />
                          ))}
                        </span>
                      )}
                      <span className="min-w-0">
                        <b className="block max-w-[150px] truncate">
                          {p.userId ? (
                            <UserName userId={p.userId}>{p.username}</UserName>
                          ) : (
                            p.username
                          )}
                        </b>
                        {multi && (
                          <span className="rounded bg-accent-danger/15 px-1.5 text-[10px] font-black text-accent-danger">
                            {multi}
                          </span>
                        )}
                      </span>
                    </span>
                  </td>
                  <td className="tabular-nums">
                    <b>
                      {p.kills}/{p.deaths}/{p.assists}
                    </b>
                    <span className="block text-[11px] text-text-muted">
                      {kdaRatio(p.kills, p.deaths, p.assists)}
                    </span>
                  </td>
                  <td className="pr-4 tabular-nums">
                    {orDash(p.damage)}
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-white/10">
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${((p.damage ?? 0) / maxDamage) * 100}%`,
                          background: color,
                        }}
                      />
                    </span>
                  </td>
                  <td className="tabular-nums text-text-secondary">
                    {orDash(p.damageTaken)}
                  </td>
                  <td className="tabular-nums text-text-secondary">
                    {orDash(p.gold, kFmt)}
                  </td>
                  <td className="tabular-nums">
                    {orDash(p.cs)}
                    {minutes && p.cs != null && (
                      <span className="block text-[11px] text-text-muted">
                        분당 {(p.cs / minutes).toFixed(1)}
                      </span>
                    )}
                  </td>
                  <td className="tabular-nums">
                    {orDash(p.visionScore)}
                    {p.wardsPlaced != null && (
                      <span className="block text-[11px] text-text-muted">
                        설치 {p.wardsPlaced} · 제거 {p.wardsKilled ?? 0}
                      </span>
                    )}
                  </td>
                  <td className="pr-4">
                    {items.length > 0 ? (
                      <span className="flex gap-0.5">
                        {items.map((id, j) =>
                          id > 0 ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={j}
                              src={getItemIcon(id)}
                              alt=""
                              className={cn(
                                "h-6 w-6 rounded",
                                j === 6 && "ml-1 rounded-full",
                              )}
                            />
                          ) : (
                            <span
                              key={j}
                              className={cn(
                                "h-6 w-6 rounded bg-white/5",
                                j === 6 && "ml-1 rounded-full",
                              )}
                            />
                          ),
                        )}
                      </span>
                    ) : (
                      <span className="text-text-muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    );
  };

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-7 py-6">
      {/* 머리 — 승리 진영·킬 스코어·MVP */}
      <div
        className={cn(
          "flex items-center gap-6 rounded-2xl bg-bg-tertiary p-6",
          blueWon
            ? "bg-gradient-to-r from-[#4f8cff]/25 to-transparent"
            : data.winnerSide
              ? "bg-gradient-to-r from-accent-danger/20 to-transparent"
              : "",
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
              승리 · {blueWon ? blueName : redName}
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
                {kFmt(r.mvp.damage)}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 팀 비교 — 오브젝트는 기록이 있을 때만(임시 결과엔 없다) */}
      <div
        data-team-summary
        className="grid gap-x-5 gap-y-3 rounded-2xl bg-bg-tertiary px-5 py-4"
        style={{
          gridTemplateColumns: `repeat(${Math.min(summary.length, 8)}, minmax(0, 1fr))`,
        }}
      >
        {summary.map((row) => {
          const total = row.b + row.r;
          const pct = total > 0 ? (row.b / total) * 100 : 50;
          const f = row.fmt ?? ((n: number) => n.toLocaleString());
          return (
            <div key={row.label}>
              <p className="text-center text-[11px] font-extrabold text-text-muted">
                {row.label}
              </p>
              <p className="mt-1 flex justify-between text-[15px] font-black tabular-nums">
                <span style={{ color: BLUE }}>{f(row.b)}</span>
                <span style={{ color: RED }}>{f(row.r)}</span>
              </p>
              <div className="mt-1 flex h-1.5 overflow-hidden rounded-full">
                <div style={{ width: `${pct}%`, background: BLUE }} />
                <div style={{ width: `${100 - pct}%`, background: RED }} />
              </div>
            </div>
          );
        })}
      </div>

      {/* 골드 그래프 — Riot 기록이 들어온 판만 */}
      {timeline && (
        <div className="rounded-2xl bg-bg-tertiary p-4">
          <p className="mb-2 text-[13px] font-extrabold">골드 차이</p>
          <TeamGoldChart
            timeline={timeline}
            teams={[
              {
                name: blueName,
                color: BLUE,
                puuids: r.blue?.puuids ?? [],
                riotTeamId: r.blue?.riotTeamId ?? null,
              },
              {
                name: redName,
                color: RED,
                puuids: r.red?.puuids ?? [],
                riotTeamId: r.red?.riotTeamId ?? null,
              },
            ]}
          />
        </div>
      )}

      <div role="tablist" className="flex gap-1">
        {(
          [
            ["board", "스코어보드"],
            ["stats", "통계"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-[13px] font-extrabold",
              tab === key
                ? "bg-bg-tertiary text-text-primary"
                : "text-text-muted hover:text-text-secondary",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "board" ? (
        <>
          {board("blue")}
          {board("red")}
        </>
      ) : (
        <StatsTable
          blue={r.blue?.players ?? []}
          red={r.red?.players ?? []}
          me={me}
        />
      )}

      {r.provisional && (
        <p className="text-xs text-text-muted">
          롤 결과창 기준 임시 기록 — Riot 기록이 들어오면 공식 전적(골드
          그래프·오브젝트 포함)으로 바뀌어요
        </p>
      )}
      {!r.provisional && r.source === "client" && (
        <p className="text-xs text-text-muted">
          방장 롤 결과창으로 만든 공식 전적 — Riot 기록이 들어오면 골드
          그래프·오브젝트까지 채워져요
        </p>
      )}
    </div>
  );
}
