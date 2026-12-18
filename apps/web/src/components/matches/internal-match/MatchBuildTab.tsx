"use client";

import Image from "next/image";
import { Loader2 } from "lucide-react";
import { getChampionKoreanName } from "@nexus/types";
import { ItemTooltip } from "@/components/ItemTooltip";
import { RuneTooltip } from "@/components/RuneTooltip";
import { runeIconUrl } from "@/lib/ddragon";
import { getChampionIcon, getItemIcon } from "../match-utils";

/** 빌드 탭이 읽는 선수 한 명 */
export interface BuildPlayer {
  id: string;
  name: string;
  championName: string;
  /** 팀색(머리 띠와 같은 색) */
  teamColor: string;
  puuid?: string | null;
  item0: number;
  item1: number;
  item2: number;
  item3: number;
  item4: number;
  item5: number;
  item6: number;
  item7?: number | null;
  perks: any;
}

/**
 * 빌드 탭 — 선수 한 명을 골라 아이템 구매 순서·최종 빌드·룬을 본다.
 *
 * 일반·랭크 상세에만 있던 것을 내전 상세와 합쳤다(사용자 결정 2026-12-18). 예전 일반·랭크 상세는
 * 보고 있는 소환사 한 명의 빌드만 보여 줬는데, 여기서는 열 명 중 누구든 고를 수 있다.
 * 구매 순서는 Riot 타임라인이 있어야 한다 — 없는 판(Riot 기록이 없는 내전)은 최종 빌드와 룬만.
 */
export function MatchBuildTab({
  players,
  focusId,
  onFocus,
  timeline,
  timelineState,
}: {
  players: BuildPlayer[];
  focusId: string;
  onFocus: (id: string) => void;
  timeline: any;
  /** none: 타임라인이 없는 판 · loading: 받는 중 · ready: 받음 · failed: 못 받음 */
  timelineState: "none" | "loading" | "ready" | "failed";
}) {
  const player = players.find((p) => p.id === focusId) ?? players[0];
  if (!player) return null;

  // 타임라인의 참가자 번호 — puuid 로 맞춘다
  const timelineId: number | undefined = (
    timeline?.info?.participants ?? []
  ).find((p: any) => p.puuid && p.puuid === player.puuid)?.participantId;

  const byMinute = new Map<number, number[]>();
  if (timelineId != null) {
    for (const frame of timeline?.info?.frames ?? []) {
      for (const event of frame.events ?? []) {
        if (
          event.type === "ITEM_PURCHASED" &&
          event.participantId === timelineId
        ) {
          const minute = Math.floor(event.timestamp / 60000);
          byMinute.set(minute, [...(byMinute.get(minute) ?? []), event.itemId]);
        }
      }
    }
  }
  const minutes = [...byMinute.keys()].sort((a, b) => a - b);

  const primary = player.perks?.styles?.[0];
  const secondary = player.perks?.styles?.[1];
  const shards = player.perks?.statPerks;
  const finalItems = [
    player.item0,
    player.item1,
    player.item2,
    player.item3,
    player.item4,
    player.item5,
  ];

  return (
    <div data-card="pad" className="rounded-xl bg-bg-secondary p-3 sm:p-4">
      {/* 선수 고르기 — 팀색 밑줄로 진영을 나눈다 */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="선수">
        {players.map((p) => {
          const active = p.id === player.id;
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={active}
              title={`${getChampionKoreanName(p.championName)} · ${p.name}`}
              onClick={() => onFocus(p.id)}
              className={`rounded-lg p-0.5 transition-opacity ${
                active ? "bg-bg-elevated" : "opacity-50 hover:opacity-90"
              }`}
            >
              <Image
                src={getChampionIcon(p.championName)}
                alt={p.championName}
                width={36}
                height={36}
                className="h-9 w-9 rounded-md"
              />
              <span
                className="mx-auto mt-0.5 block h-0.5 w-6 rounded-full"
                style={{ backgroundColor: p.teamColor }}
              />
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-sm font-bold text-text-primary">
        {getChampionKoreanName(player.championName)}
        <span className="ml-1.5 text-xs font-medium text-text-tertiary">
          {player.name}
        </span>
      </p>

      <h3 className="mb-2 mt-4 text-xs font-bold text-text-muted">
        아이템 구매 순서
      </h3>
      {timelineState === "loading" ? (
        <p className="flex items-center gap-2 py-3 text-xs text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin" />
          타임라인을 불러오는 중이에요
        </p>
      ) : minutes.length === 0 ? (
        <p className="rounded-lg bg-bg-tertiary/50 p-3 text-xs text-text-tertiary">
          {timelineState === "none"
            ? "Riot 기록이 없는 판이라 구매 순서는 볼 수 없어요."
            : timelineState === "failed"
              ? "타임라인을 불러오지 못했어요."
              : "아이템 구매 기록이 없어요."}
        </p>
      ) : (
        // 분 단위로 줄을 넘긴다 — 한 줄로 이으면 긴 판에서 가로로 밀어 봐야 했다
        <ol className="flex flex-wrap gap-x-1 gap-y-3">
          {minutes.map((minute) => (
            <li
              key={minute}
              className="flex flex-col items-center gap-1 rounded-lg bg-bg-tertiary/50 px-1.5 py-1.5"
            >
              <span className="flex gap-0.5">
                {byMinute.get(minute)!.map((itemId, index) => (
                  <ItemTooltip key={index} itemId={String(itemId)}>
                    <Image
                      src={getItemIcon(itemId)}
                      unoptimized
                      alt=""
                      width={28}
                      height={28}
                      className="h-7 w-7 rounded"
                    />
                  </ItemTooltip>
                ))}
              </span>
              <span className="text-[10px] tabular-nums text-text-tertiary">
                {minute}분
              </span>
            </li>
          ))}
        </ol>
      )}

      <h3 className="mb-2 mt-5 text-xs font-bold text-text-muted">최종 빌드</h3>
      <div className="flex flex-wrap items-center gap-1.5">
        {finalItems.map((itemId, index) => (
          <span
            key={index}
            className="h-10 w-10 rounded-md border border-bg-elevated bg-bg-tertiary"
          >
            {itemId !== 0 && (
              <ItemTooltip itemId={String(itemId)}>
                <Image
                  src={getItemIcon(itemId)}
                  unoptimized
                  alt=""
                  width={40}
                  height={40}
                  className="h-full w-full rounded-md"
                />
              </ItemTooltip>
            )}
          </span>
        ))}
        <span className="ml-1 h-10 w-10 rounded-full border border-bg-elevated bg-bg-tertiary">
          {player.item6 !== 0 && (
            <ItemTooltip itemId={String(player.item6)}>
              <Image
                src={getItemIcon(player.item6)}
                unoptimized
                alt="장신구"
                width={40}
                height={40}
                className="h-full w-full rounded-full"
              />
            </ItemTooltip>
          )}
        </span>
        {!!player.item7 && (
          <span className="h-10 w-10 rounded-md border border-amber-500/40 bg-bg-tertiary">
            <ItemTooltip itemId={String(player.item7)}>
              <Image
                src={getItemIcon(player.item7)}
                unoptimized
                alt="역할 퀘스트 칸"
                width={40}
                height={40}
                className="h-full w-full rounded-md"
              />
            </ItemTooltip>
          </span>
        )}
      </div>

      {primary && (
        <>
          <h3 className="mb-2 mt-5 text-xs font-bold text-text-muted">룬</h3>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <RuneRow label="주 특성" style={primary} keystone />
            {secondary && <RuneRow label="보조 특성" style={secondary} />}
            {shards && (
              <div>
                <p className="mb-1.5 text-[10px] text-text-tertiary">
                  능력치 파편
                </p>
                <div className="flex items-center gap-1.5">
                  {[shards.offense, shards.flex, shards.defense]
                    .filter(Boolean)
                    .map((perkId: number, index: number) => (
                      <RuneIcon key={index} runeId={perkId} size={20} />
                    ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function RuneIcon({ runeId, size }: { runeId: number; size: number }) {
  return (
    <RuneTooltip runeId={runeId}>
      <Image
        src={runeIconUrl({ runeId })}
        unoptimized
        alt=""
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="rounded-full bg-bg-tertiary"
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
      />
    </RuneTooltip>
  );
}

/** 룬 계열 한 줄 — 계열 아이콘, 핵심 룬(크게), 나머지 룬 */
function RuneRow({
  label,
  style,
  keystone = false,
}: {
  label: string;
  style: { style?: number; selections?: { perk: number }[] };
  keystone?: boolean;
}) {
  return (
    <div>
      <p className="mb-1.5 text-[10px] text-text-tertiary">{label}</p>
      <div className="flex items-center gap-1.5">
        {style.style && (
          <span className="opacity-60">
            <RuneIcon runeId={style.style} size={22} />
          </span>
        )}
        {(style.selections ?? []).map((selection, index) => (
          <RuneIcon
            key={selection.perk}
            runeId={selection.perk}
            size={keystone && index === 0 ? 34 : 24}
          />
        ))}
      </div>
    </div>
  );
}
