"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { shopApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import {
  findCosmetic,
  MEDAL_LABEL,
  SLOT_LABEL,
  useCosmeticCatalog,
  type CosmeticItem,
} from "@/components/cosmetics/catalog";
import { LiveBanner } from "@/components/cosmetics/live-banner";
import { CosmeticPreview } from "@/components/cosmetics/CosmeticPreview";
import { MEDAL_QUERY_KEY } from "@/components/cosmetics/MedalChip";
import { medalApi } from "@/lib/api-client";
import { CarouselFrame, useCarousel } from "./carousel";

/** 한 장에 같이 보여 줄 일반 상품 수 */
const GROUP_SIZE = 3;

type ShownItem = CosmeticItem & { basePrice: number; discountPercent: number };
type Slide =
  { kind: "banner"; item: ShownItem } | { kind: "group"; items: ShownItem[] };

/**
 * 앱 홈 「상점」 캐러셀(시안 C1, 2026-12-10).
 * - 라이브 프로필 배경은 한 장에 그것 하나만 크게(영상이 움직인다)
 * - 나머지(카드 장식·아바타 테두리·닉네임 글꼴)는 한 장에 세 개씩 모아서
 * 상품표는 상점 화면과 같은 서버 진열(이름·가격·할인·숨김)을 따르고, 이미 가진 건 뺀다.
 * 다 가졌으면 판매 중인 걸 전부 보여 준다. 누르면 상점으로.
 *
 * tall — 「방송 중」이 없어 이 블록이 커졌을 때(묶음 칸 그림도 키운다)
 */
export function ShopCarousel({ tall = false }: { tall?: boolean }) {
  const user = useAuthStore((s) => s.user);
  const loggedIn = useAuthStore((s) => s.isAuthenticated);
  const allCosmetics = useCosmeticCatalog();
  const { data: shop } = useQuery({
    queryKey: ["shop"],
    queryFn: shopApi.getShop,
    enabled: loggedIn,
    staleTime: 60 * 1000,
  });
  // 가진 메달 — 제목 줄 메달 칩과 같은 쿼리
  const { data: medal } = useQuery({
    queryKey: MEDAL_QUERY_KEY,
    queryFn: medalApi.getMine,
    enabled: loggedIn,
    staleTime: 30 * 1000,
  });

  const items = pickItems(shop?.items, allCosmetics);
  const slides = toSlides(items);
  const { index, setIndex, step, hoverProps } = useCarousel(slides.length);
  const slide = slides[index];
  const previewH = tall ? 176 : 112;

  return (
    <section
      data-home-shop
      {...hoverProps}
      className="flex shrink-0 flex-col rounded-lg bg-bg-tertiary px-4 py-3.5"
      style={{ height: tall ? 300 : 238 }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[13px] font-extrabold text-text-secondary">상점</h2>
        <div className="flex items-center gap-3">
          {medal && (
            <span className="text-xs font-extrabold tabular-nums text-amber-300">
              {MEDAL_LABEL} {medal.balance.toLocaleString()}
            </span>
          )}
          <Link href="/shop" className="text-xs font-bold text-accent-primary">
            전체 →
          </Link>
        </div>
      </div>

      {!slide ? (
        <p className="py-2 text-[13px] text-text-muted">
          지금 파는 상품이 없어요
        </p>
      ) : (
        <CarouselFrame
          count={slides.length}
          index={index}
          onStep={step}
          onDot={setIndex}
          label="상품"
        >
          {slide.kind === "banner" ? (
            // 라이브 배경 한 장 — 배경이 칸을 가득 채우고 이름·가격은 아래 어둠 위에
            <Link
              key={slide.item.code}
              href="/shop"
              className="absolute inset-0 block"
            >
              {slide.item.liveBanner && (
                <LiveBanner
                  code={slide.item.liveBanner}
                  className="absolute inset-0"
                />
              )}
              <span className="absolute left-2.5 top-2.5 rounded bg-amber-300 px-2 py-0.5 text-[11px] font-extrabold text-black">
                움직이는 프로필 배경
              </span>
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3.5 pb-3 pt-8">
                <b className="block truncate text-base font-extrabold text-white">
                  {slide.item.name}
                </b>
                <Price item={slide.item} className="text-xs" />
              </span>
            </Link>
          ) : (
            // 나머지 상품 — 세 개를 나란히(점이 아래에 오도록 밑을 비운다)
            <div
              key={slide.items.map((it) => it.code).join(",")}
              className="grid h-full grid-cols-3 gap-2.5 pb-6"
            >
              {slide.items.map((item) => (
                <Link
                  key={item.code}
                  href="/shop"
                  className="flex min-w-0 flex-col overflow-hidden rounded-md bg-bg-secondary transition-colors hover:bg-bg-elevated"
                >
                  <div className="min-h-0 flex-1 overflow-hidden">
                    <CosmeticPreview
                      item={item}
                      height={previewH}
                      username={user?.username ?? "플레이어"}
                      avatar={user?.avatar}
                    />
                  </div>
                  <span className="shrink-0 px-2 pb-1.5 pt-1">
                    <span className="block truncate text-xs font-bold text-text-primary">
                      {item.name}
                    </span>
                    <span className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="truncate text-text-muted">
                        {SLOT_LABEL[item.slot]}
                      </span>
                      <Price item={item} unit={false} />
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </CarouselFrame>
      )}
    </section>
  );
}

/** 가격 — 할인 중이면 원래 값을 줄 그어 앞에. unit=false 면 「메달」을 뺀다(좁은 칸) */
function Price({
  item,
  className,
  unit = true,
}: {
  item: ShownItem;
  className?: string;
  unit?: boolean;
}) {
  return (
    <span
      className={`whitespace-nowrap font-extrabold tabular-nums text-amber-300 ${className ?? ""}`}
    >
      {item.discountPercent > 0 && (
        <span className="mr-1 font-bold text-white/50 line-through">
          {item.basePrice.toLocaleString()}
        </span>
      )}
      {item.price.toLocaleString()}
      {unit && ` ${MEDAL_LABEL}`}
    </span>
  );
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

/** 묶음 장은 최대 네 장(열두 개) — 홈은 맛보기, 나머지는 상점에서 */
const MAX_GROUPS = 4;

/**
 * 라이브 배경은 한 장씩, 나머지는 세 개씩 묶어서. 라이브 배경 장을 묶음 장 사이사이에 고르게
 * 끼운다 — 몰아 두면 배경이 한 바퀴에 한 번 잠깐만 나온다.
 */
function toSlides(items: ShownItem[]): Slide[] {
  const banners = items.filter(
    (it) => it.slot === "PROFILE_BANNER" && it.liveBanner,
  );
  // 종류를 섞는다 — 진열 순서 그대로면 앞 장들이 카드 장식으로만 찬다
  const rest = mixBySlot(
    items.filter((it) => !(it.slot === "PROFILE_BANNER" && it.liveBanner)),
  );
  const groups: Slide[] = [];
  for (
    let i = 0;
    i < rest.length && groups.length < MAX_GROUPS;
    i += GROUP_SIZE
  ) {
    groups.push({ kind: "group", items: rest.slice(i, i + GROUP_SIZE) });
  }
  if (banners.length === 0) return groups;
  // 배경 하나 뒤에 묶음 몇 장씩 — 배경 수로 묶음을 고르게 나눈다
  const per = Math.ceil(groups.length / banners.length);
  return banners.flatMap((item, i) => [
    { kind: "banner" as const, item },
    ...groups.slice(i * per, (i + 1) * per),
  ]);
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
