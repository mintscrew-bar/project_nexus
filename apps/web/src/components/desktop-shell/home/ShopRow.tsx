"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Medal } from "lucide-react";
import { cn } from "@/lib/utils";
import { shopApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import {
  findCosmetic,
  SLOT_LABEL,
  useCosmeticCatalog,
  type CosmeticItem,
} from "@/components/cosmetics/catalog";
import { CosmeticPreview } from "@/components/cosmetics/CosmeticPreview";
import { HomeSection } from "./HomeSection";

type ShownItem = CosmeticItem & { basePrice: number; discountPercent: number };

/** 한 줄 칸 수 — 프로필 배경은 두 칸, 나머지는 한 칸씩 */
const COLUMNS = 6;
/**
 * 미리보기 높이 — 상점 화면(카드 236 · 나머지 200)을 홈 칸 폭(상점 칸의 약 95%)에 맞춰 줄인 값.
 * 카드 장식은 세로로 긴 로비 카드가 다 들어가게 다른 종류보다 높다(상점과 같다).
 */
const PREVIEW_HEIGHT = { card: 224, other: 190 };

/**
 * 앱 홈 「상점」(시안 A 스크롤, 2026-12-16) — 상점 화면과 같은 모양의 상품 칸을 한 줄로.
 * 상품 종류마다 미리보기 형식이 다르다: 프로필 배경은 두 칸 폭의 넓은 그림, 카드 장식은 내 이름이 들어간
 * 로비 카드, 아바타 장식은 둥근 아바타, 닉네임 글꼴은 내 닉네임과 채팅 한 줄.
 * 예전 캐러셀은 종류와 상관없이 같은 높이 칸에 넣어 넘겼다.
 * 상품표는 상점과 같은 서버 진열(이름·가격·할인·숨김)을 따르고, 이미 가진 건 뺀다. 누르면 상점으로.
 *
 * 화면 아래쪽 구역이라 보일 때만 그린다 — 카드 장식·배경 영상이 안 보이는 곳에서 돌지 않게.
 */
export function ShopRow() {
  const user = useAuthStore((s) => s.user);
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const allCosmetics = useCosmeticCatalog();
  const { data: shop } = useQuery({
    queryKey: ["shop"],
    queryFn: shopApi.getShop,
    enabled: loggedIn,
    staleTime: 60 * 1000,
  });
  const { ref, near } = useNearViewport<HTMLDivElement>();
  const items = pickRow(pickItems(shop?.items, allCosmetics));

  return (
    <HomeSection data-home-shop="" title="상점" moreHref="/shop">
      {/* 칸 높이를 미리 잡아 둔다 — 그리기 전후로 아래 구역이 밀리지 않게 */}
      <div ref={ref} className="min-h-[286px]">
        {items.length === 0 ? (
          <p className="rounded-lg bg-bg-tertiary px-4 py-5 text-[13px] text-text-muted">
            지금 파는 상품이 없어요
          </p>
        ) : (
          near && (
            // 카드 장식 칸이 더 높다 — 이름·가격 줄이 맞도록 아래를 맞춘다
            <div className="grid grid-cols-6 items-end gap-3">
              {items.map((item) => (
                <Link
                  key={item.code}
                  href="/shop"
                  data-home-shop-item={item.slot}
                  className={cn(
                    "flex min-w-0 flex-col overflow-hidden rounded-lg border bg-bg-tertiary transition-colors",
                    // 프로필 배경은 가로로 긴 배너라 두 칸을 쓴다(상점과 같다)
                    item.slot === "PROFILE_BANNER" && "col-span-2",
                    item.rarity === "RARE"
                      ? "border-amber-300/25 hover:border-amber-300/50"
                      : "border-white/[0.06] hover:border-white/20",
                  )}
                >
                  <CosmeticPreview
                    item={item}
                    username={user?.username ?? "플레이어"}
                    avatar={user?.avatar}
                    height={
                      item.slot === "CARD_FRAME"
                        ? PREVIEW_HEIGHT.card
                        : PREVIEW_HEIGHT.other
                    }
                  />
                  <span className="block space-y-0.5 border-t border-white/[0.06] px-3 py-2.5">
                    <span className="block truncate text-sm font-bold text-text-primary">
                      {item.name}
                    </span>
                    <span className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-text-muted">
                        {SLOT_LABEL[item.slot]}
                      </span>
                      <span className="flex items-center gap-1 whitespace-nowrap tabular-nums">
                        {item.discountPercent > 0 && (
                          <span className="text-text-tertiary line-through">
                            {item.basePrice.toLocaleString()}
                          </span>
                        )}
                        <span className="font-bold text-text-primary">
                          {item.price.toLocaleString()}
                        </span>
                        <Medal className="h-3 w-3 text-amber-300" aria-hidden />
                      </span>
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          )
        )}
      </div>
    </HomeSection>
  );
}

/** 화면 가까이(위아래 300px) 왔는지 — 멀어지면 다시 false 라 안의 애니메이션이 내려간다 */
function useNearViewport<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      rootMargin: "300px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return { ref, near };
}

/**
 * 한 줄에 놓을 상품 — 프로필 배경 하나(두 칸)를 맨 앞에, 남은 칸은 종류를 섞어 채운다.
 * 진열 순서 그대로면 앞이 카드 장식으로만 찬다.
 */
function pickRow(items: ShownItem[]): ShownItem[] {
  const banner = items.find(
    (it) => it.slot === "PROFILE_BANNER" && it.liveBanner,
  );
  const rest = mixBySlot(items.filter((it) => it.slot !== "PROFILE_BANNER"));
  return banner
    ? [banner, ...rest.slice(0, COLUMNS - 2)]
    : rest.slice(0, COLUMNS);
}

/**
 * 보여 줄 상품 — 서버 진열(판매 중, 순서 그대로)에서 가진 것을 뺀다. 다 가졌으면 판매 중 전부.
 * 서버 상품표를 받기 전(로그아웃 포함)에는 코드 기본 상품표로.
 */
function pickItems(
  states: Awaited<ReturnType<typeof shopApi.getShop>>["items"] | undefined,
  fallback: CosmeticItem[],
): ShownItem[] {
  if (!states) {
    return fallback.map((it) => ({
      ...it,
      basePrice: it.price,
      discountPercent: 0,
    }));
  }
  const build = (owned: boolean) =>
    states
      .filter((st) => st.onSale && (owned || !st.owned))
      .map((st) => {
        const item = findCosmetic(st.code);
        return item
          ? {
              ...item,
              name: st.name ?? item.name,
              price: st.price,
              basePrice: st.basePrice ?? st.price,
              discountPercent: st.discountPercent ?? 0,
            }
          : null;
      })
      .filter((v): v is ShownItem => v !== null);
  const notOwned = build(false);
  return notOwned.length > 0 ? notOwned : build(true);
}

/** 종류별 줄에서 하나씩 번갈아 꺼낸다(카드 장식 → 아바타 → 닉네임 → 카드 장식 …), 종류 안 순서는 그대로 */
function mixBySlot(items: ShownItem[]): ShownItem[] {
  const bySlot = new Map<string, ShownItem[]>();
  for (const it of items) {
    const list = bySlot.get(it.slot) ?? [];
    list.push(it);
    bySlot.set(it.slot, list);
  }
  const queues = [...bySlot.values()];
  const out: ShownItem[] = [];
  while (out.length < items.length) {
    for (const q of queues) {
      const next = q.shift();
      if (next) out.push(next);
    }
  }
  return out;
}
