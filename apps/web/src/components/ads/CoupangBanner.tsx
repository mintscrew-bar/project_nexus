"use client";

import { useEffect, useRef, useState } from "react";
import { useDesktopBridge } from "@/hooks/useDesktopBridge";

/**
 * 쿠팡 파트너스 다이나믹 배너.
 *
 * 쿠팡 배너는 만들 때 정한 픽셀 크기로 고정돼 화면에 맞춰 줄어들지 않는다.
 * 그래서 크기별로 배너를 따로 만들어 두고(파트너스 화면 「배너 만들기」),
 * 자리의 실제 폭을 재서 들어가는 것 하나만 그린다.
 * - 둘을 다 그려 놓고 CSS 로 하나를 숨기면 숨긴 쪽도 요청이 나가 노출 수가 두 번 잡힌다.
 * - 랭킹 옆 칸처럼 화면은 넓어도 자리가 좁은 곳이 있어, 화면 폭이 아니라 자리 폭으로 고른다.
 */
const COUPANG_BANNERS = [
  // 넓은 자리 — 상품 여러 개가 넘어가는 캐러셀
  { id: 1074114, template: "carousel", width: 728, height: 90 },
  // 좁은 자리(폰) — 한 줄 띠
  { id: 1074120, template: "banner", width: 320, height: 50 },
] as const;

/** 파트너스 추적 코드 — 수익이 이 계정으로 잡힌다 */
const COUPANG_TRACKING_CODE = "AF7106272";

type CoupangBannerSpec = (typeof COUPANG_BANNERS)[number];

/** 자리 폭에 들어가는 가장 큰 배너. 어느 것도 안 들어가면 null */
function pickBanner(width: number): CoupangBannerSpec | null {
  return COUPANG_BANNERS.find((banner) => width >= banner.width) ?? null;
}

function bannerSrc(banner: CoupangBannerSpec): string {
  const params = new URLSearchParams({
    id: String(banner.id),
    template: banner.template,
    trackingCode: COUPANG_TRACKING_CODE,
    subId: "",
    width: String(banner.width),
    height: String(banner.height),
  });
  return `https://ads-partners.coupang.com/widgets.html?${params.toString()}`;
}

export function CoupangBanner({ className }: { className?: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  // 아직 재지 않았으면 undefined, 쟀는데 들어갈 배너가 없으면 null
  const [banner, setBanner] = useState<CoupangBannerSpec | null | undefined>(
    undefined,
  );
  // 데스크톱 앱 안에서는 다른 광고와 마찬가지로 자리째 숨긴다
  const { ready: desktopChecked, bridge: desktopBridge } = useDesktopBridge();

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;

    // 폭이 0 이면(브레이크포인트에 따라 숨겨진 쪽) 아무것도 고르지 않는다 —
    // 안 보이는 자리에서 배너를 요청하지 않게 한다.
    const measure = () => setBanner(pickBanner(el.clientWidth));
    measure();

    if (!("ResizeObserver" in window)) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (desktopBridge) return null;

  return (
    <div ref={boxRef} className={className}>
      {desktopChecked && banner && (
        <div className="flex flex-col items-center gap-1.5">
          <iframe
            // 배너가 바뀌면 iframe 을 새로 만든다 — 주소만 바꾸면 이전 크기 화면이 잠깐 남는다
            key={banner.id}
            src={bannerSrc(banner)}
            width={banner.width}
            height={banner.height}
            title="쿠팡 파트너스 추천 상품"
            loading="lazy"
            scrolling="no"
            // 쿠팡이 준 코드 그대로 — 어느 페이지에서 눌렀는지 쿠팡이 알아야 실적이 잡힌다
            referrerPolicy="unsafe-url"
            className="block max-w-full border-0"
          />
          {/* 공정위 추천·보증 심사지침에 따른 필수 고지 — 지우면 파트너스 약관 위반이다 */}
          <p className="break-keep text-center text-[10px] leading-snug text-text-tertiary">
            이 배너는 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를
            제공받습니다.
          </p>
        </div>
      )}
    </div>
  );
}
