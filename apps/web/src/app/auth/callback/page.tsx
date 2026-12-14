"use client";

import { Suspense, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/auth-store";
import { takePostLoginRedirect } from "@/lib/post-login-redirect";
import { DEFAULT_GAME_PREFIX } from "@/lib/game-links";

function AuthCallbackContent() {
  const router = useRouter();
  const { completeOAuthLogin } = useAuthStore();
  const processed = useRef(false);

  useEffect(() => {
    // 중복 실행 방지 (StrictMode 이중 마운트 포함)
    if (processed.current) return;
    processed.current = true;

    // 토큰은 URL이 아니라 직전 라우트 핸들러가 심어둔 HTTP-only refresh 쿠키로 온다.
    // 쿠키 → /api/auth/refresh → 메모리 저장 순서라 URL·로그·Referer에 남지 않는다.
    completeOAuthLogin()
      .then(() => {
        const redirect = takePostLoginRedirect();
        // 목적지가 없으면 롤 홈으로 간다. 배그가 2026-12-14 빠져 게임이 롤
        // 하나라, 로그인한 사람을 종합 홈(랜딩)에 다시 세울 이유가 없어졌다.
        // 신규 사용자도 설정 페이지로 강제 이동시키지 않는다 — 온보딩 모달은
        // 헤더의 UserMenu 가 띄우므로 롤 홈에서도 그대로 이어진다.
        router.push(redirect ?? DEFAULT_GAME_PREFIX);
      })
      .catch(() => {
        router.push("/auth/login?error=session_failed");
      });
  }, [router, completeOAuthLogin]);

  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-accent-primary mx-auto mb-4"></div>
        <p className="text-text-secondary">로그인 처리 중...</p>
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-screen">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-accent-primary mx-auto mb-4"></div>
            <p className="text-text-secondary">로딩 중...</p>
          </div>
        </div>
      }
    >
      <AuthCallbackContent />
    </Suspense>
  );
}
