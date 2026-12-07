"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { getChampionIconUrl } from "@/app/[game]/tournaments/[id]/lobby/_components/icons";
import { STAT_SECTIONS, formatStat, statValue } from "./stat-sections";

/**
 * 롤 결과창 「통계」 탭과 같은 표 — 열은 블루 5명·레드 5명, 줄은 구역별 항목.
 * 내 열은 금색으로 강조, 아무도 값이 없는 줄·구역은 숨기고, 남의 빈 값은 「—」.
 */
export function StatsTable({
  blue,
  red,
  me,
}: {
  blue: any[];
  red: any[];
  me: string | undefined;
}) {
  const players = [...blue, ...red];
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggle = (title: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  const isMe = (p: any) => !!p?.userId && p.userId === me;

  return (
    <div
      data-stats-table
      className="overflow-x-auto rounded-2xl bg-bg-tertiary px-4 pb-3"
    >
      <table className="w-full table-fixed text-[13px]">
        <colgroup>
          <col className="w-[220px]" />
          {players.map((_, i) => (
            <col key={i} />
          ))}
        </colgroup>
        {/* 머리 — 챔피언 얼굴, 블루·레드 테 */}
        <thead>
          <tr>
            <th />
            {players.map((p, i) => (
              <th key={i} className="py-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={getChampionIconUrl(p.championName)}
                  alt={p.username ?? ""}
                  title={p.username ?? ""}
                  className={cn(
                    "mx-auto h-9 w-9 rounded-full ring-2",
                    i < blue.length ? "ring-[#4f8cff]" : "ring-accent-danger",
                    isMe(p) && "ring-[#f4c430]",
                  )}
                />
              </th>
            ))}
          </tr>
        </thead>
        {STAT_SECTIONS.map((section) => {
          const rows = section.rows.filter((row) =>
            players.some((p) => statValue(p, row.key) !== null),
          );
          if (rows.length === 0) return null;
          const open = !closed.has(section.title);
          return (
            <tbody key={section.title} data-stat-section>
              <tr>
                <td colSpan={players.length + 1} className="pt-2">
                  <button
                    type="button"
                    onClick={() => toggle(section.title)}
                    aria-expanded={open}
                    className="flex w-full items-center gap-1.5 rounded-md bg-white/5 px-2 py-1.5 text-left text-[13px] font-extrabold"
                  >
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 transition-transform",
                        !open && "-rotate-90",
                      )}
                    />
                    {section.title}
                  </button>
                </td>
              </tr>
              {open &&
                rows.map((row) => (
                  <tr
                    key={row.key}
                    data-stat-row={row.label}
                    className="hover:bg-white/[0.03]"
                  >
                    <td className="truncate py-1.5 pl-3 text-text-secondary">
                      {row.label}
                    </td>
                    {players.map((p, i) => {
                      const raw = statValue(p, row.key);
                      return (
                        <td
                          key={i}
                          data-me={isMe(p) ? "true" : "false"}
                          className={cn(
                            "text-center tabular-nums",
                            isMe(p)
                              ? "font-bold text-[#f4c430]"
                              : "text-text-primary",
                            raw === null && "text-text-muted",
                          )}
                        >
                          {raw === null ? "—" : formatStat(raw, row.format)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
