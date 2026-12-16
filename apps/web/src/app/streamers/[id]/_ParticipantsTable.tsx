"use client";

import { Fragment, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Download,
  Search,
  SlidersHorizontal,
  Table2,
} from "lucide-react";
import { getChampionKoreanName } from "@nexus/types";
import {
  streamerApi,
  type HostAdjustedRoleTiers,
  type StreamerParticipantRow,
} from "@/lib/api-client";
import {
  HostTierAdjustModal,
  MY_TIER_ADJUSTMENTS_KEY,
} from "@/components/domain/HostTierAdjustModal";
import { useToast } from "@/components/ui/Toast";
import { getChampionIcon } from "@/components/matches/match-utils";
import { userProfilePath } from "@/lib/profile-routes";
import { cn } from "@/lib/utils";

/*
 * 내전 참가자 통계표 (엑셀형) — 스트리머의 방송 내전에 뛴 시청자 전원.
 * 머리를 누르면 그 칸으로 정렬(한 번 더 누르면 반대로), 닉네임 검색.
 * 스트리머 본인은 CSV(엑셀) 로 내려받을 수 있다 — 시청자 이벤트·보상 정리용.
 * 스트리머 본인에게는 닉네임 옆에 「내 방 티어」 칸이 더 보인다(2026-12-17) — 내 방에서만 쓰는 라인별 티어를
 * 방을 열지 않고도 여기서 조정한다. 방 로비에서 조정한 것과 같은 값이다.
 */

const ROLE_KO: Record<string, string> = {
  TOP: "탑",
  JUNGLE: "정글",
  MID: "미드",
  ADC: "원딜",
  SUPPORT: "서폿",
};

/**
 * 줄무늬 바탕 — 반투명이면 가로로 밀 때 고정 칸(#·닉네임) 뒤로 다른 칸이 비친다.
 * 카드 바탕과 섞은 불투명 색을 쓴다.
 */
const ZEBRA =
  "bg-[color-mix(in_srgb,rgb(var(--color-bg-tertiary))_45%,rgb(var(--color-bg-secondary)))]";

const ROLE_ORDER = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
const APEX_TIERS = new Set(["MASTER", "GRANDMASTER", "CHALLENGER"]);

/** 조정해 둔 라인들 — 칸에는 라인 이름만, 풀이(title)에는 티어까지 */
function adjustedLanes(adjustment: HostAdjustedRoleTiers | undefined) {
  const lanes = ROLE_ORDER.flatMap((role) => {
    const t = adjustment?.[role];
    if (!t?.tier) return [];
    const detail = APEX_TIERS.has(t.tier) ? `${t.lp ?? 0}LP` : (t.rank ?? "");
    return [
      {
        name: ROLE_KO[role] ?? role,
        text: `${ROLE_KO[role] ?? role} ${t.tier} ${detail}`.trim(),
      },
    ];
  });
  return {
    count: lanes.length,
    // 칸이 좁아 세 라인부터는 개수로 줄인다(풀이에 전부 나온다)
    label:
      lanes.length <= 2
        ? lanes.map((lane) => lane.name).join("·")
        : `${lanes.length}라인`,
    detail: lanes.map((lane) => lane.text).join(", "),
  };
}

/** 처음에 보이는 줄 수 — 「더 보기」로 늘린다 */
const PAGE_SIZE = 20;

type SortKey =
  | "username"
  | "games"
  | "wins"
  | "losses"
  | "winRate"
  | "score"
  | "kda"
  | "mvp"
  | "ace"
  | "commendations"
  | "sessions"
  | "firstAt"
  | "lastAt";

interface Column {
  key: SortKey | null;
  label: string;
  /** 숫자 칸은 오른쪽 정렬 */
  numeric?: boolean;
  title?: string;
}

const COLUMNS: Column[] = [
  { key: "username", label: "닉네임" },
  { key: "games", label: "판", numeric: true },
  { key: "wins", label: "승", numeric: true },
  { key: "losses", label: "패", numeric: true },
  { key: "winRate", label: "승률", numeric: true },
  {
    key: "score",
    label: "점수",
    numeric: true,
    title: "이 방송 내전만으로 다시 계산한 점수 (50에서 시작)",
  },
  {
    key: null,
    label: "평균 K/D/A",
    numeric: true,
    title: "Riot 기록이 있는 판의 평균",
  },
  { key: "kda", label: "KDA", numeric: true },
  { key: "mvp", label: "MVP", numeric: true },
  { key: "ace", label: "ACE", numeric: true },
  { key: "commendations", label: "칭찬", numeric: true },
  {
    key: "sessions",
    label: "방송",
    numeric: true,
    title: "참가한 방송 회차 수",
  },
  { key: "firstAt", label: "첫 참가" },
  { key: "lastAt", label: "마지막 참가" },
  { key: null, label: "라인" },
  { key: null, label: "챔피언" },
];

const winRate = (r: StreamerParticipantRow) =>
  r.games > 0 ? r.wins / r.games : -1;

function sortValue(r: StreamerParticipantRow, key: SortKey): number | string {
  switch (key) {
    case "username":
      return r.username;
    case "winRate":
      return winRate(r);
    case "kda":
      return r.kda ?? -1;
    case "firstAt":
    case "lastAt":
      return new Date(r[key]).getTime();
    default:
      return r[key];
  }
}

/** "2026-11-25T..." → "11/25" (올해가 아니면 "25.11/25") */
function shortDate(iso: string): string {
  const d = new Date(iso);
  const md = `${d.getMonth() + 1}/${d.getDate()}`;
  return d.getFullYear() === new Date().getFullYear()
    ? md
    : `${String(d.getFullYear()).slice(2)}.${md}`;
}

function percent(r: StreamerParticipantRow): string {
  return r.games > 0 ? `${Math.round((r.wins / r.games) * 100)}%` : "-";
}

/** CSV 한 칸 — 쉼표·따옴표·줄바꿈이 있으면 감싼다 */
function csvCell(value: string | number | null): string {
  const s = value === null ? "" : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 엑셀에서 한글이 깨지지 않게 BOM 을 붙여 내려받는다 */
function downloadCsv(rows: StreamerParticipantRow[], streamerName: string) {
  const header = [
    "닉네임",
    "판",
    "승",
    "패",
    "승률",
    "점수",
    "평균 킬",
    "평균 데스",
    "평균 어시",
    "KDA",
    "MVP",
    "ACE",
    "받은 칭찬",
    "참가 방송",
    "첫 참가",
    "마지막 참가",
    "라인",
    "챔피언",
  ];
  const lines = rows.map((r) =>
    [
      r.username,
      r.games,
      r.wins,
      r.losses,
      percent(r),
      r.score.toFixed(1),
      r.avgKills,
      r.avgDeaths,
      r.avgAssists,
      r.kda,
      r.mvp,
      r.ace,
      r.commendations,
      r.sessions,
      r.firstAt.slice(0, 10),
      r.lastAt.slice(0, 10),
      r.roles.map((x) => `${ROLE_KO[x.role] ?? x.role} ${x.games}`).join(" / "),
      r.champions
        .map((c) => `${getChampionKoreanName(c.name)} ${c.games}`)
        .join(" / "),
    ]
      .map(csvCell)
      .join(","),
  );
  const csv = "﻿" + [header.join(","), ...lines].join("\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${streamerName}_내전참가자_${new Date()
    .toISOString()
    .slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ParticipantsTable({
  rows,
  isOwner,
  streamerName,
}: {
  rows: StreamerParticipantRow[];
  isOwner: boolean;
  streamerName: string;
}) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({
    key: "games",
    desc: true,
  });
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const { addToast } = useToast();
  // 스트리머 본인만 — 내가 정해 둔 조정(누가 조정돼 있는지 표시)과 조정 창
  const [adjustTarget, setAdjustTarget] = useState<{
    userId: string;
    username: string;
  } | null>(null);
  const { data: adjustments } = useQuery({
    queryKey: MY_TIER_ADJUSTMENTS_KEY,
    queryFn: () => streamerApi.getMyTierAdjustments(),
    enabled: isOwner,
    staleTime: 30_000,
  });
  const adjustedCount = isOwner
    ? rows.filter((r) => adjustedLanes(adjustments?.[r.userId]).count > 0)
        .length
    : 0;

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? rows.filter((r) => r.username.toLowerCase().includes(q))
      : rows;
    return [...filtered].sort((a, b) => {
      const va = sortValue(a, sort.key);
      const vb = sortValue(b, sort.key);
      const cmp =
        typeof va === "string" && typeof vb === "string"
          ? va.localeCompare(vb, "ko")
          : (va as number) - (vb as number);
      // 같으면 판수 많은 순으로 고정 — 정렬을 바꿔도 줄이 들쭉날쭉하지 않게
      return (sort.desc ? -cmp : cmp) || b.games - a.games;
    });
  }, [rows, sort, query]);

  const onSort = (key: SortKey) =>
    setSort((prev) =>
      prev.key === key
        ? { key, desc: !prev.desc }
        : // 닉네임은 가나다순, 나머지는 큰 값부터
          { key, desc: key !== "username" },
    );

  if (rows.length === 0) return null;

  return (
    <div className="p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 text-xl font-bold text-text-primary">
          <Table2 className="h-5 w-5 text-accent-primary" />
          내전 참가자 통계
          <span className="text-sm font-medium text-text-tertiary">
            {rows.length}명
          </span>
          {adjustedCount > 0 && (
            <span className="whitespace-nowrap rounded bg-amber-400/15 px-1.5 py-0.5 text-xs font-bold text-amber-200">
              티어 조정 {adjustedCount}명
            </span>
          )}
        </h2>
        <div className="ml-auto flex items-center gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE_SIZE);
              }}
              placeholder="닉네임 검색"
              className="w-40 rounded-lg border border-bg-elevated bg-bg-tertiary py-1.5 pl-8 pr-3 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-primary focus:outline-none"
            />
          </label>
          {isOwner && (
            <button
              type="button"
              onClick={() => downloadCsv(sorted, streamerName)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-bg-tertiary px-3 py-1.5 text-sm font-bold text-text-primary transition-colors hover:bg-bg-elevated"
              title="지금 보이는 정렬·검색 그대로 엑셀 파일(CSV)로 받기"
            >
              <Download className="h-4 w-4" />
              엑셀로 받기
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg">
        <table className="w-full min-w-[1080px] border-collapse text-sm tabular-nums">
          <thead>
            <tr className="bg-bg-tertiary text-xs text-text-secondary">
              {/* 폭을 40px 로 못 박는다 — 표가 눌려 이 칸이 좁아지면 left-10 인 닉네임 고정 칸이 옆 칸을 덮는다 */}
              <th className="sticky left-0 z-10 w-10 min-w-10 bg-bg-tertiary px-2 py-2.5 text-center font-bold">
                #
              </th>
              {COLUMNS.map((col) => {
                const active = col.key !== null && sort.key === col.key;
                return (
                  <Fragment key={col.label}>
                    <th
                      title={col.title}
                      className={cn(
                        "whitespace-nowrap px-3 py-2.5 font-bold",
                        col.numeric ? "text-right" : "text-left",
                        col.key === "username" &&
                          "sticky left-10 z-10 bg-bg-tertiary",
                      )}
                    >
                      {col.key ? (
                        <button
                          type="button"
                          onClick={() => onSort(col.key!)}
                          className={cn(
                            "inline-flex items-center gap-0.5 transition-colors hover:text-text-primary",
                            active && "text-accent-primary",
                          )}
                        >
                          {col.label}
                          {active &&
                            (sort.desc ? (
                              <ArrowDown className="h-3 w-3" />
                            ) : (
                              <ArrowUp className="h-3 w-3" />
                            ))}
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                    {isOwner && col.key === "username" && (
                      <th
                        title="내가 연 방에서만 쓰는 라인별 티어 — 눌러서 조정"
                        className="whitespace-nowrap py-2.5 pr-1 text-left font-bold"
                      >
                        내 방 티어
                      </th>
                    )}
                  </Fragment>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, limit).map((r, i) => (
              <tr
                key={r.userId}
                // 줄무늬로 줄을 가른다 — 칸 사이 세로줄 없이 엑셀처럼 읽히게
                className={cn(
                  "transition-colors hover:bg-accent-primary/[0.08]",
                  i % 2 === 1 && ZEBRA,
                )}
              >
                <td
                  className={cn(
                    "sticky left-0 px-2 py-2 text-center text-xs text-text-tertiary",
                    i % 2 === 1 ? ZEBRA : "bg-bg-secondary",
                  )}
                >
                  {i + 1}
                </td>
                <td
                  className={cn(
                    "sticky left-10 max-w-[160px] px-3 py-2",
                    i % 2 === 1 ? ZEBRA : "bg-bg-secondary",
                  )}
                >
                  <Link
                    href={userProfilePath(r.userId)}
                    className="block truncate font-bold text-text-primary hover:text-accent-primary"
                  >
                    {r.username}
                  </Link>
                </td>
                {isOwner && (
                  // 닉네임 칸 바로 옆이라 왼쪽 여백은 뺀다 — 앱(본문 1240px)에서 표가 가로로 넘치지 않게
                  <td className="py-2 pr-1">
                    <AdjustCell
                      username={r.username}
                      adjustment={adjustments?.[r.userId]}
                      onClick={() =>
                        setAdjustTarget({
                          userId: r.userId,
                          username: r.username,
                        })
                      }
                    />
                  </td>
                )}
                <td className="px-3 py-2 text-right font-bold text-text-primary">
                  {r.games}
                </td>
                <td className="px-3 py-2 text-right text-accent-success">
                  {r.wins}
                </td>
                <td className="px-3 py-2 text-right text-accent-danger">
                  {r.losses}
                </td>
                <td className="px-3 py-2 text-right text-text-primary">
                  {percent(r)}
                </td>
                <td className="px-3 py-2 text-right font-bold text-accent-primary">
                  {r.score.toFixed(1)}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right text-text-secondary">
                  {r.avgKills === null ? (
                    <span className="text-text-muted">-</span>
                  ) : (
                    <>
                      {r.avgKills} /{" "}
                      <span className="text-accent-danger">{r.avgDeaths}</span>{" "}
                      / {r.avgAssists}
                    </>
                  )}
                </td>
                <td
                  className={cn(
                    "px-3 py-2 text-right font-bold",
                    r.kda === null
                      ? "text-text-muted"
                      : r.kda >= 4
                        ? "text-accent-gold"
                        : r.kda >= 3
                          ? "text-accent-primary"
                          : "text-text-primary",
                  )}
                >
                  {r.kda === null ? "-" : r.kda.toFixed(2)}
                </td>
                <td className="px-3 py-2 text-right">
                  {r.mvp > 0 ? (
                    <span className="font-bold text-accent-gold">{r.mvp}</span>
                  ) : (
                    <span className="text-text-muted">0</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  {r.ace > 0 ? (
                    <span className="font-bold text-accent-primary">
                      {r.ace}
                    </span>
                  ) : (
                    <span className="text-text-muted">0</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right text-text-primary">
                  {r.commendations}
                </td>
                <td className="px-3 py-2 text-right text-text-primary">
                  {r.sessions}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-text-secondary">
                  {shortDate(r.firstAt)}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-text-secondary">
                  {shortDate(r.lastAt)}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-text-secondary">
                  {r.roles.length === 0 ? (
                    <span className="text-text-muted">-</span>
                  ) : (
                    r.roles
                      .slice(0, 2)
                      .map((x) => ROLE_KO[x.role] ?? x.role)
                      .join(" · ")
                  )}
                </td>
                <td className="px-3 py-2">
                  {r.champions.length === 0 ? (
                    <span className="text-text-muted">-</span>
                  ) : (
                    <span className="flex gap-1">
                      {r.champions.map((c) => (
                        <Image
                          key={c.name}
                          src={getChampionIcon(c.name)}
                          alt={getChampionKoreanName(c.name)}
                          title={`${getChampionKoreanName(c.name)} ${c.games}판`}
                          width={22}
                          height={22}
                          className="h-[22px] w-[22px] rounded"
                        />
                      ))}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sorted.length === 0 && (
        <p className="py-8 text-center text-sm text-text-tertiary">
          「{query}」 와 맞는 참가자가 없어요.
        </p>
      )}
      {sorted.length > limit && (
        <div className="mt-3 text-center">
          <button
            type="button"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
            className="rounded-lg bg-bg-tertiary px-4 py-2 text-sm font-bold text-text-secondary transition-colors hover:bg-bg-elevated hover:text-text-primary"
          >
            더 보기 ({sorted.length - limit}명 남음)
          </button>
        </div>
      )}
      <p className="mt-3 text-xs text-text-tertiary">
        스트리머 본인은 빼고 셉니다 · K/D/A·KDA·챔피언은 Riot 기록이 있는 판만
      </p>
      {isOwner && (
        <>
          <p className="mt-1 text-xs text-text-tertiary">
            「내 방 티어」는 나에게만 보여요. 여기서 정한 라인별 티어는 내가 연
            방에서만 쓰이고, 방 로비에서 조정한 것과 같은 값이에요.
          </p>
          <HostTierAdjustModal
            target={adjustTarget}
            onClose={() => setAdjustTarget(null)}
            onError={(message) => addToast(message, "error")}
          />
        </>
      )}
    </div>
  );
}

/** 「내 방 티어」 칸 — 조정해 둔 라인이 있으면 금빛으로 라인 이름을, 없으면 흐린 「조정」 단추 */
function AdjustCell({
  username,
  adjustment,
  onClick,
}: {
  username: string;
  adjustment: HostAdjustedRoleTiers | undefined;
  onClick: () => void;
}) {
  const lanes = adjustedLanes(adjustment);
  const adjusted = lanes.count > 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${username} 티어 조정`}
      title={adjusted ? `내 방 티어 — ${lanes.detail}` : "내 방 티어 조정"}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-xs font-bold transition-colors",
        adjusted
          ? "bg-amber-400/15 text-amber-200 hover:bg-amber-400/25"
          : "bg-bg-tertiary text-text-muted hover:bg-bg-elevated hover:text-text-primary",
      )}
    >
      <SlidersHorizontal className="h-3 w-3" aria-hidden />
      {adjusted ? lanes.label : "조정"}
    </button>
  );
}
