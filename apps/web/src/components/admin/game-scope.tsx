"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { GAMES, enabledGames, type GameTitle } from "@nexus/types";

/**
 * 관리자 화면의 게임 범위.
 *
 * 게임마다 방도 클랜도 다른 집단이라 게임으로 좁혀 볼 수 있게 한다. 화면마다
 * 드롭다운을 두면 탭을 옮길 때마다 다시 고르게 되므로, 범위를 위에서 한 번 정하고
 * 아래가 따라간다.
 *
 * **`null` 은 전체**다. 유저 신고나 전체 방 수처럼 게임을 가리지 않고 봐야 하는 일이 있다.
 *
 * URL 에 싣는다(`?game=lol`). 새로고침해도 유지되고, 운영자끼리 링크를
 * 주고받을 때 같은 화면을 본다.
 */
type AdminGameScope = {
  /** 선택된 게임. `null` 이면 전체 */
  game: GameTitle | null;
  setGame: (game: GameTitle | null) => void;
  /** API 쿼리에 그대로 넘길 값 */
  gameParam: GameTitle | undefined;
};

const Ctx = createContext<AdminGameScope | null>(null);

function parseGame(raw: string | null): GameTitle | null {
  if (!raw) return null;
  const slug = raw.toLowerCase();
  const found = enabledGames().find((g) => g.slug === slug);
  return found?.title ?? null;
}

export function AdminGameScopeProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const game = parseGame(searchParams.get("game"));

  const setGame = useCallback(
    (next: GameTitle | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next) params.set("game", GAMES[next].slug);
      else params.delete("game");
      const query = params.toString();
      router.replace(query ? `/admin?${query}` : "/admin", { scroll: false });
    },
    [router, searchParams],
  );

  const value = useMemo<AdminGameScope>(
    () => ({ game, setGame, gameParam: game ?? undefined }),
    [game, setGame],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdminGameScope(): AdminGameScope {
  const ctx = useContext(Ctx);
  if (!ctx) {
    throw new Error(
      "useAdminGameScope 는 AdminGameScopeProvider 안에서만 쓸 수 있습니다.",
    );
  }
  return ctx;
}

/**
 * 화면 안 게임 필터 칩 — 전체 / 게임별.
 *
 * 메뉴는 기능별로 고정이고, 게임으로 나뉘는
 * 화면(방·클랜·커뮤니티·스트리머·통계)만 화면 안에서 이 칩으로 거른다. 고른 값은 주소의
 * `?game=` 에 실려 같은 칩을 가진 다른 화면으로 옮겨도 유지된다.
 */
export function AdminGameFilter({ className }: { className?: string }) {
  const { game, setGame } = useAdminGameScope();
  const options: Array<{ value: GameTitle | null; label: string }> = [
    { value: null, label: "전체" },
    ...enabledGames().map((g) => ({
      value: g.title as GameTitle | null,
      label: g.shortLabel,
    })),
  ];

  return (
    <div
      className={`inline-flex items-center gap-0.5 rounded-lg bg-bg-tertiary p-0.5 ${className ?? ""}`}
      role="radiogroup"
      aria-label="게임으로 거르기"
    >
      {options.map((opt) => {
        const active = game === opt.value;
        return (
          <button
            key={opt.label}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setGame(opt.value)}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
              active
                ? "bg-bg-primary text-accent-primary shadow-sm"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
