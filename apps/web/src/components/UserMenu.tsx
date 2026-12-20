"use client";

import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import { Avatar } from "./ui/Avatar";
import {
  BookOpen,
  LogOut,
  User,
  Settings,
  LifeBuoy,
  ChevronDown,
  Shield,
  Sun,
  Moon,
} from "lucide-react";
import { DiscordIcon } from "@/components/icons/DiscordIcon";
import { NEXUS_DISCORD_INVITE_URL } from "@/lib/constants";
import { usePersistentTheme } from "@/hooks/usePersistentTheme";
import Link from "next/link";
import { useState, useRef, useEffect } from "react";
import { resetOnboardingGuides } from "@/lib/onboarding";
import { defaultPostLoginPath } from "@/lib/post-login-redirect";
import { userApi } from "@/lib/api-client";
import { gamePath, useNavigationGame } from "@/hooks/useCurrentGame";
import { myProfilePath } from "@/lib/profile-routes";

export function UserMenu() {
  const { user, isAuthenticated, isLoading, logout } = useAuthStore();
  // 사람의 프로필은 하나다. 게임 경로에서는 해당 기록 탭을 처음 열어 줄 뿐,
  // 메뉴에 게임별 프로필을 따로 만들지 않는다.
  const gameInPath = useNavigationGame();
  const [isOpen, setIsOpen] = useState(false);
  // 헤더에 따로 있던 테마 버튼을 메뉴 안으로 옮겼다(헤더 정리)
  const { resolvedTheme, toggleTheme } = usePersistentTheme();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // 인증 초기화 중: 로그인 버튼 대신 스켈레톤을 보여줘서 깜빡임 방지
  if (isLoading) {
    // 좁은 폰에서는 아바타 자리만큼만 — 이름은 sm 부터 보인다
    return (
      <div className="w-9 sm:w-28 h-9 bg-bg-tertiary rounded-lg animate-pulse" />
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <Link
        href="/auth/login"
        className="px-6 py-2.5 bg-accent-primary hover:bg-accent-hover active:bg-accent-active text-accent-on font-medium rounded-lg transition-colors duration-150 text-sm"
      >
        로그인
      </Link>
    );
  }

  // user.avatar is already a full URL from the backend
  const avatarUrl = user.avatar || null;

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        data-tour="user-menu"
        // 헤더의 다른 아이콘 버튼과 같은 높이(폰 40px·그 위 44px)
        className="flex min-h-10 min-w-10 sm:min-h-11 sm:min-w-11 items-center justify-center gap-2 p-1 sm:p-1.5 rounded-lg hover:bg-bg-tertiary transition-colors duration-150"
      >
        <Avatar
          src={avatarUrl}
          fallback={user.username}
          size="sm"
          status="online"
        />
        <span className="text-text-primary font-medium hidden sm:block">
          {user.username}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 text-text-tertiary transition-transform duration-200 hidden sm:block",
            isOpen && "rotate-180",
          )}
        />
      </button>

      {isOpen && (
        <div className="absolute right-0 top-full mt-2 w-56 bg-bg-secondary border border-bg-tertiary rounded-xl shadow-xl animate-scale-in origin-top-right overflow-hidden z-50">
          <div className="p-3 border-b border-bg-tertiary">
            <p className="font-semibold text-text-primary">{user.username}</p>
            <p className="text-sm text-text-tertiary">내 계정</p>
          </div>

          <div className="p-1">
            <Link
              href={myProfilePath(gameInPath)}
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-3 px-3 py-2 text-text-secondary hover:text-text-primary hover:bg-bg-tertiary rounded-lg transition-colors"
            >
              <User className="h-4 w-4" />
              <span>내 프로필</span>
            </Link>
            <Link
              href="/settings"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-3 px-3 py-2 text-text-secondary hover:text-text-primary hover:bg-bg-tertiary rounded-lg transition-colors"
            >
              <Settings className="h-4 w-4" />
              <span>설정</span>
            </Link>
            {/* 가이드 — 위쪽 메뉴에서 옮겨 왔다(2026-12-10). 보고 있는 게임의 가이드로 */}
            <Link
              href={gamePath(gameInPath, "/guide")}
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-3 px-3 py-2 text-text-secondary hover:text-text-primary hover:bg-bg-tertiary rounded-lg transition-colors"
            >
              <LifeBuoy className="h-4 w-4" />
              <span>가이드</span>
            </Link>
            <button
              type="button"
              onClick={async () => {
                setIsOpen(false);
                resetOnboardingGuides(user.id);
                // 계정에 남은 확인 이력도 지워야 안내가 다시 뜬다.
                await userApi
                  .updateSettings({ onboardingSeen: false })
                  .catch(() => {});
                // 메모리에 남은 안내 확인 상태를 전부 버리려고 일부러 전체 새로고침.
                // 랜딩(`/`)은 로그인한 사람을 다시 홈으로 넘기므로 처음부터 홈으로 보낸다.
                window.location.assign(defaultPostLoginPath());
              }}
              className="flex w-full items-center gap-3 px-3 py-2 text-text-secondary hover:text-text-primary hover:bg-bg-tertiary rounded-lg transition-colors"
            >
              <BookOpen className="h-4 w-4" />
              <span>사용 가이드 다시 보기</span>
            </button>
          </div>

          {/*
            헤더 정리 — 자주 안 누르는 테마·관리자·Discord 는 헤더 아이콘에서 이 메뉴로 옮겼다.
            헤더 바깥에는 배경음악·메달(출석)·친구·알림만 남는다.
          */}
          <div className="p-1 border-t border-bg-tertiary">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex w-full items-center gap-3 px-3 py-2 text-text-secondary hover:text-text-primary hover:bg-bg-tertiary rounded-lg transition-colors"
            >
              {resolvedTheme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
              <span>
                {resolvedTheme === "dark" ? "밝은 화면으로" : "어두운 화면으로"}
              </span>
            </button>
            {(user.role === "ADMIN" || user.role === "MODERATOR") && (
              <Link
                href="/admin"
                onClick={() => setIsOpen(false)}
                className="flex items-center gap-3 px-3 py-2 text-text-secondary hover:text-text-primary hover:bg-bg-tertiary rounded-lg transition-colors"
              >
                <Shield className="h-4 w-4" />
                <span>관리자 패널</span>
              </Link>
            )}
            <a
              href={NEXUS_DISCORD_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-3 px-3 py-2 text-text-secondary hover:text-text-primary hover:bg-bg-tertiary rounded-lg transition-colors"
            >
              <DiscordIcon className="h-4 w-4" />
              <span>Discord 커뮤니티</span>
            </a>
          </div>

          <div className="p-1 border-t border-bg-tertiary">
            <button
              onClick={() => {
                setIsOpen(false);
                logout();
              }}
              className="flex items-center gap-3 px-3 py-2 w-full text-accent-danger hover:bg-accent-danger/10 rounded-lg transition-colors"
            >
              <LogOut className="h-4 w-4" />
              <span>로그아웃</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
