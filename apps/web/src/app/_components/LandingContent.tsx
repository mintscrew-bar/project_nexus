// 종합 홈(`/`) 랜딩 — 머리말·본문·푸터를 묶는다. 본문은 landing/LandingSections 가 서버에서 그린다.
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { LandingBodyScroll } from "./LandingBodyScroll";
import { UserMenu } from "@/components/UserMenu";
import { BgmToggle } from "@/components/bgm/BgmToggle";
import { DesktopLcuStatus } from "@/components/layout/DesktopLcuStatus";
import { LandingMobileNav } from "./LandingMobileNav";
import { LandingSections } from "./landing/LandingSections";
import { GUIDE_BASE } from "@/lib/guide-links";

const footerLinks = [
  { href: "/about", label: "서비스 소개" },
  { href: `${GUIDE_BASE}/guide`, label: "가이드 · 자료" },
  { href: "/community", label: "커뮤니티" },
  { href: "/contact", label: "문의" },
  { href: "/privacy", label: "개인정보처리방침" },
  { href: "/terms", label: "이용약관" },
];

/**
 * 종합 홈 헤더 메뉴.
 *
 * 전에는 인페이지 앵커(`#auction`·`#auto-balance`·`#operations`)와 실제 경로를
 * 섞어 두고 구분을 주지 않아, 누르기 전에는 스크롤인지 이동인지 알 수 없었다.
 * "내전 방" 은 `/lol/tournaments` 라서 종합 홈에서 누르면 말없이 롤로 갔다.
 *
 * 게임을 고르지 않는 경로만 남긴다 — 게임으로 들어가는 입구는 첫 화면의
 * 「내전 시작하기 / 열린 내전 보기」 버튼이다. 가이드는 게임 헤더에서 본다.
 */
const landingNavLinks = [
  { href: "/about", label: "서비스 소개" },
  { href: "/community", label: "커뮤니티" },
  { href: "/clans", label: "클랜" },
];

function LandingFooter() {
  return (
    <footer className="border-t border-white/[0.07] bg-[#0b0c10] px-5 py-10 sm:px-6">
      <div className="mx-auto flex max-w-[1480px] flex-col gap-7 text-sm text-white/60">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div>
            <Logo size="sm" />
            <p className="mt-3 max-w-md text-xs leading-5 text-white/60">
              롤 내전의 로비, 팀 구성, 경기 결과를 연결하는 운영 플랫폼입니다
            </p>
          </div>
          <nav className="flex flex-wrap gap-x-5 gap-y-2">
            {footerLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="transition-colors hover:text-white/70"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>
        <p className="border-t border-white/[0.06] pt-6 text-[11px] leading-5 text-white/60">
          Project Nexus isn&apos;t endorsed by Riot Games and doesn&apos;t
          reflect the views or opinions of Riot Games or anyone officially
          involved in producing or managing Riot Games properties; League of
          Legends and Riot Games are trademarks or registered trademarks of Riot
          Games, Inc
        </p>
      </div>
    </footer>
  );
}

function LandingHeader() {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-bg-tertiary bg-bg-secondary px-3 py-2 md:px-4 md:py-3">
      <div className="mx-auto flex w-full items-center gap-2">
        <LandingMobileNav links={landingNavLinks} />
        <Link
          href="/"
          className="flex flex-shrink-0 items-center"
          aria-label="Nexus 홈"
        >
          <Logo className="h-8 w-auto" />
        </Link>

        <nav
          aria-label="랜딩 페이지 주요 메뉴"
          className="hidden min-w-0 flex-1 md:block"
        >
          <div className="flex items-center justify-center gap-1">
            {landingNavLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-lg px-3 py-2 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-bg-tertiary hover:text-text-primary"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {/*
            앱 헤더와 같은 `UserMenu` 를 쓴다. `/` 에서는 AppShell 이 앱 헤더를
            감싸지 않아서 여기에 "로그인"만 박아 두면 세션이 멀쩡해도 로그아웃된
            것처럼 보였고, 그래서 전에는 전용 버튼(`LandingAuthAction`)을 따로
            뒀다. 그 버튼은 로그인한 사람을 "내 대시보드" 라는 앱에 없는 이름으로
            `lastGameOrDefault()` 로 보내서, 게임을 고른 적 없는 사람은 롤 홈으로
            끌려갔다. `UserMenu` 는 아바타·설정·로그아웃을 이미 들고 있고,
            프로필은 게임을 이름으로 고르게 한다.
          */}
          {/* 랜딩에서도 배경음악이 나오므로 끄는 버튼을 같이 둔다 */}
          {/* 데스크톱 앱 안에서만 — 롤 클라이언트 연결 상태 */}
          <DesktopLcuStatus />
          <BgmToggle />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

export default function LandingContent() {
  return (
    // 바탕색은 본문(landing.module.css 의 돌빛)과 맞춘다 — 머리말 아래 틈이 다른 색으로 비치지 않게
    <main className="min-h-screen overflow-x-clip break-keep bg-[#e9e8e4] pt-12 md:pt-16">
      <LandingBodyScroll />
      <LandingHeader />
      <LandingSections />
      <LandingFooter />
    </main>
  );
}
