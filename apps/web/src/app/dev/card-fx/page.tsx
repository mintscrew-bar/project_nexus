"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { RealSizeLobbyCard } from "@/components/cosmetics/CosmeticPreview";

/**
 * 개발 전용 — 카드 장식 하나를 실제 로비 카드로 크게 띄운다(움직임 녹화·확인용).
 * 예: /dev/card-fx?code=FX_SAKURA&zoom=2
 */
function CardFx() {
  const q = useSearchParams();
  const code = q.get("code") ?? "FX_SAKURA";
  const zoom = Number(q.get("zoom") ?? 2);
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#111]">
      <RealSizeLobbyCard
        scale={zoom}
        frameCode={code}
        p={{
          id: "preview",
          userId: "me",
          username: "벚꽃러버",
          avatar: "/images/placeholders/non-avatar-256.png",
          isHost: false,
          isReady: true,
        }}
      />
    </div>
  );
}

export default function CardFxPage() {
  return (
    <Suspense>
      <CardFx />
    </Suspense>
  );
}
