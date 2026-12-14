"use client";

import { Suspense, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/auth-store";
import {
  defaultPostLoginPath,
  takePostLoginRedirect,
} from "@/lib/post-login-redirect";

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
        // 목적지가 없으면 웹은 롤 홈, 데스크톱 앱은 앱 홈(defaultPostLoginPath).
        // 신규 사용자도 설정 페이지로 강제 이동시키지 않는다.
        router.push(redirect ?? defaultPostLoginPath());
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
