"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { defaultPostLoginPath } from "@/lib/post-login-redirect";
import { useAuthStore } from "@/stores/auth-store";

/**
 * 종합 홈(`/`).
 *
 * 랜딩은 `page.tsx` 에서 서버 컴포넌트로 렌더해 prop 으로 받으므로, SSR·검색봇에
 * 본문이 그대로 나간다.
 *
 * 로그인한 사람은 여기 세우지 않고 롤 홈으로 넘긴다(사용자 결정 2026-12-21).
 * 로고·로그인 직후 이동은 이미 롤 홈으로 가지만(12-14·12-15), 도메인을 직접 치거나
 * 즐겨찾기·옛 `/dashboard` 주소·404 화면의 「홈으로」로는 여전히 랜딩에 왔다. 랜딩 헤더는
 * 메뉴가 서비스 소개·커뮤니티·클랜뿐이라 내전·전적·랭킹·친구·알림이 없다 — 헤더를 앱처럼
 * 고치는 대신, 어느 길로 오든 앱 화면에 서게 한다.
 *
 * - 목적지는 로그인 직후와 같다(`defaultPostLoginPath` — 웹은 롤 홈, 앱 본창은 앱 홈).
 * - 로그인 여부는 브라우저에서만 알 수 있어(새 탭은 세션 복원 요청이 끝나야 안다)
 *   랜딩이 잠깐 보였다가 넘어갈 수 있다.
 * - 로그아웃은 저장된 로그인 정보를 지운 뒤 전체 새로고침으로 오므로 여기 그대로 남는다.
 * - 로그인한 채로 소개를 보려면 `/about`.
 */
export default function HomeClient({ landing }: { landing: React.ReactNode }) {
  const router = useRouter();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  useEffect(() => {
    if (isAuthenticated) router.replace(defaultPostLoginPath());
  }, [isAuthenticated, router]);

  return <>{landing}</>;
}
