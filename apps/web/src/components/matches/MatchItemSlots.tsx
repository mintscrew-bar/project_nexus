"use client";

import Image from "next/image";
import { ItemTooltip } from "@/components/ItemTooltip";
import { itemIconUrl, fallbackTo } from "@/lib/ddragon";
import { cn } from "@/lib/utils";

interface ItemHolder {
  item0: number;
  item1: number;
  item2: number;
  item3: number;
  item4: number;
  item5: number;
  /** 장신구 */
  item6: number;
  /** 역할 퀘스트 칸 — 원딜은 퀘스트를 끝내면 신발이 여기로 옮겨 간다 */
  item7?: number | null;
}

type SlotKind = "item" | "trinket" | "quest";

/**
 * 한 선수의 아이템 칸 — 아이템 여섯 + 장신구 + 역할 퀘스트 칸.
 *
 * - grid: 네 칸씩 두 줄(윗줄 아이템 셋 + 장신구, 아랫줄 아이템 셋 + 퀘스트 칸).
 *   퀘스트 칸이 생기면서 여덟 칸이 돼 한 줄로는 이름·기록 자리를 밀어냈다.
 * - row: 한 줄(폰의 둘째 줄처럼 높이가 없는 자리).
 * 퀘스트 칸이 빈 판(옛 패치·칼바람)은 grid 에서는 자리만 비워 두고, row 에서는 그리지 않는다.
 */
export function MatchItemSlots({
  participant,
  version,
  layout,
  className,
}: {
  participant: ItemHolder;
  version: string | null;
  layout: "grid" | "row";
  className?: string;
}) {
  const p = participant;
  const quest = p.item7 ?? 0;
  const slots: Array<{ id: number; kind: SlotKind }> =
    layout === "grid"
      ? [
          { id: p.item0, kind: "item" },
          { id: p.item1, kind: "item" },
          { id: p.item2, kind: "item" },
          { id: p.item6, kind: "trinket" },
          { id: p.item3, kind: "item" },
          { id: p.item4, kind: "item" },
          { id: p.item5, kind: "item" },
          { id: quest, kind: "quest" },
        ]
      : [
          ...[p.item0, p.item1, p.item2, p.item3, p.item4, p.item5].map(
            (id) => ({ id, kind: "item" as const }),
          ),
          { id: p.item6, kind: "trinket" },
          ...(quest ? [{ id: quest, kind: "quest" as const }] : []),
        ];

  return (
    <div
      className={cn(
        layout === "grid"
          ? "grid grid-cols-4 gap-1"
          : "flex items-center gap-0.5",
        className,
      )}
    >
      {slots.map((slot, index) => {
        const round = slot.kind === "trinket";
        return (
          <div
            key={index}
            className={cn(
              "bg-bg-tertiary border",
              layout === "grid"
                ? "h-6 w-6 [@container(min-width:900px)]:h-7 [@container(min-width:900px)]:w-7"
                : "h-5 w-5",
              round ? "rounded-full" : "rounded-md",
              // 퀘스트 칸은 아이템이 들어 있을 때만 테두리 색으로 구분한다
              slot.kind === "quest" && slot.id
                ? "border-amber-500/40"
                : "border-bg-elevated",
              // 빈 퀘스트 칸은 자리만 지킨다(줄이 어긋나지 않게)
              slot.kind === "quest" && !slot.id && "opacity-0",
            )}
          >
            {slot.id !== 0 && (
              <ItemTooltip itemId={String(slot.id)}>
                <Image
                  src={
                    version
                      ? itemIconUrl(slot.id, version)
                      : "/icons/items/" + slot.id + ".png"
                  }
                  unoptimized
                  alt={
                    slot.kind === "trinket"
                      ? "장신구"
                      : slot.kind === "quest"
                        ? "역할 퀘스트 칸"
                        : "아이템"
                  }
                  width={32}
                  height={32}
                  className={cn(
                    "h-full w-full",
                    round ? "rounded-full" : "rounded-md",
                  )}
                  onError={fallbackTo("/icons/items/" + slot.id + ".png")}
                />
              </ItemTooltip>
            )}
          </div>
        );
      })}
    </div>
  );
}
