"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { commendationTagLabel } from "@/lib/commendation";
import {
  LANE_KO,
  ResultSequence,
  roundLine,
  seriesScore,
} from "./ResultSequence";
import { BackgroundMotion } from "./BackgroundMotion";
import type { ReactNode } from "react";
import { getChampionIconUrl } from "@/app/[game]/tournaments/[id]/lobby/_components/icons";
import { getTierIcon } from "@/lib/tier-icon";
import { CHAMPION_ID_TO_KEY } from "@/lib/ddragon-champion-ids";
import { getRoleIcon, normalizeRole } from "@/lib/role-icon";
import {
  isEnglishLabel,
  playerDisplayName,
  sideColor,
  resolveLook,
  teamDisplayName,
  useBroadcastLook,
} from "./look";
import { useResetOn } from "@/hooks/useResetOn";
import {
  EmptyPortraitSlot,
  PortraitParticipantCard,
  portraitCardSize,
} from "@/app/[game]/tournaments/[id]/lobby/_components/PortraitParticipantCard";
import {
  findCosmetic,
  useCosmeticCatalog,
} from "@/components/cosmetics/catalog";
import { CosmeticEffect } from "@/components/cosmetics/effects";
import { LiveBanner } from "@/components/cosmetics/live-banner";
import { AvatarDecoration } from "@/components/cosmetics/avatar-effects";
import { UserName } from "@/components/cosmetics/UserName";
import {
  fitWaitingGrid,
  WAITING_CARD_CELL,
  WAITING_ROW_CELL,
} from "./waiting-layout";
import {
  BracketBoard,
  BracketHeader,
  focusOf,
  layoutBracket,
} from "./BracketBoard";

/**
 * Nexus Broadcast HUD scenes.
 * 공통 언어: 검정 기반, 얇은 라인, 큰 숫자, 팀 컬러 포인트.
 */

const DEFAULT_ACCENT = "#8B5CF6";

const broadcastBgCss = `
@keyframes nexus-particle-rise {
  0% { transform: translate(0, 0); opacity: 0; }
  10% { opacity: 1; }
  90% { opacity: 1; }
  100% { transform: translate(var(--drift, 0px), -1120px); opacity: 0; }
}
@keyframes nexus-live-bg-pan {
  0% { transform: translate3d(-3%, -2%, 0) scale(1.04); }
  50% { transform: translate3d(3%, 2%, 0) scale(1.08); }
  100% { transform: translate3d(-3%, -2%, 0) scale(1.04); }
}
@keyframes nexus-live-scan {
  0% { transform: translateX(-22%); opacity: 0.18; }
  50% { opacity: 0.34; }
  100% { transform: translateX(22%); opacity: 0.18; }
}
@keyframes nexus-roster-in-left {
  from { opacity: 0; transform: translate3d(-44px, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes nexus-roster-in-right {
  from { opacity: 0; transform: translate3d(44px, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes nexus-result-rise {
  from { opacity: 0; transform: translate3d(0, 24px, 0) scale(0.98); }
  to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
}
/* 다른 경기 속보 — 오른쪽에서 들어왔다가 같은 쪽으로 빠진다 */
@keyframes nexus-side-result-in {
  from { opacity: 0; transform: translate3d(120%, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes nexus-side-result-out {
  from { opacity: 1; transform: translate3d(0, 0, 0); }
  to { opacity: 0; transform: translate3d(120%, 0, 0); }
}
`;

/**
 * 티어별 강조색. globals.css의 --color-tier-* 와 동일한 값을 hex로 둔다.
 * (오버레이는 인라인 색상 위주로 그려지므로 tailwind 클래스 대신 hex를 쓴다)
 */
const TIER_COLORS: Record<string, string> = {
  challenger: "#f4c430",
  grandmaster: "#ff4500",
  master: "#9b30ff",
  diamond: "#b9f2ff",
  emerald: "#50c878",
  platinum: "#40e0d0",
  gold: "#ffd700",
  silver: "#c0c0c0",
  bronze: "#cd7f32",
  iron: "#8b8b8b",
};

/** 랭크(I~IV)가 의미 없는 상위 티어 — 표기에서 제외한다. */
const APEX_TIERS = new Set(["master", "grandmaster", "challenger"]);

/** 미연동·언랭 표기용 무채색 — 실제 티어 색과 확실히 구분된다. */
const NO_TIER_COLOR = "#7b7b83";

interface TierBadge {
  text: string;
  color: string;
  /** 언랭/미연동은 대응하는 엠블럼이 없어 null */
  icon: string | null;
  /** 실제 티어가 아님 — 카드 좌측 보더에는 색을 입히지 않는다 */
  dim: boolean;
}

/**
 * 티어/랭크/LP를 오버레이 표기 문자열과 색상으로 변환.
 * 참가자마다 항상 한 줄을 반환해 카드 높이를 균일하게 유지한다.
 * - tier === null  → 라이엇 계정 미연동
 * - tier === "UNRANKED" → 연동했으나 배치 전/언랭
 */
function tierBadge(
  tier?: string | null,
  rank?: string | null,
  lp?: number | null,
): TierBadge {
  const key = (tier ?? "").toLowerCase();
  if (!key) {
    return { text: "미연동", color: NO_TIER_COLOR, icon: null, dim: true };
  }

  const matched = Object.keys(TIER_COLORS).find((t) => key.includes(t));
  if (!matched) {
    // "UNRANKED" 및 예상 못 한 값 전부 여기로 떨어진다
    return { text: "UNRANKED", color: NO_TIER_COLOR, icon: null, dim: true };
  }

  // 티어명은 축약 없이 전체로 표기한다 (GOLD, PLATINUM ...)
  const parts = [matched.toUpperCase()];
  if (rank && !APEX_TIERS.has(matched)) parts.push(rank);
  if (typeof lp === "number") parts.push(`${lp}LP`);

  return {
    text: parts.join(" "),
    color: TIER_COLORS[matched],
    icon: getTierIcon(matched),
    dim: false,
  };
}

const STATUS_LABELS: Record<string, string> = {
  WAITING: "대기 중",
  AUCTION: "경매 중",
  DRAFTING: "드래프트 중",
  DRAFT: "드래프트 중",
  ROLE_SELECTION: "역할 선택",
  ROLE_SELECT: "역할 선택",
  IN_PROGRESS: "경기 중",
  COMPLETED: "종료",
};

export function statusLabel(status?: string): string {
  if (!status) return "진행 중";
  return STATUS_LABELS[status] ?? status;
}

/** 강조색 — 방송인 설정 → 클랜 강조색 → 넥서스 보라 (look.tsx resolveLook) */
export function accentOf(snapshot: any): string {
  return (
    resolveLook(snapshot?.settings, snapshot?.theme).accent || DEFAULT_ACCENT
  );
}

/** 선수 이름 — 방송인 설정에 따라 닉네임 / Riot ID / 둘 다 (look.tsx playerDisplayName) */
function PlayerName({
  player,
  fallback = "",
}: {
  player: any;
  fallback?: string;
}) {
  const { settings } = useBroadcastLook();
  return <>{playerDisplayName(player, settings.nameDisplay) || fallback}</>;
}

/** 팀 이름 — 방송인 설정에 따라 팀 이름 또는 팀장 이름 (look.tsx teamDisplayName) */
function TeamName({ team, fallback = "" }: { team: any; fallback?: string }) {
  const { settings } = useBroadcastLook();
  return (
    <>
      {team ? teamDisplayName(team, settings.teamLabel) || fallback : fallback}
    </>
  );
}

export function HudLabel({
  children,
  color,
}: {
  children: string;
  color?: string;
}) {
  // "영어 머리글 끄기" — LIVE AUCTION·STARTING LINEUP 같은 장식용 영어 줄을 숨긴다
  const { settings } = useBroadcastLook();
  if (!settings.show.englishLabels && isEnglishLabel(children)) return null;
  return (
    <p
      className="text-sm font-black uppercase tracking-[0.42em]"
      style={{ color: color ?? "rgba(255,255,255,0.42)" }}
    >
      {children}
    </p>
  );
}

function HudRule({ color }: { color: string }) {
  return (
    <div className="my-7 h-px w-full bg-white/10">
      <div className="h-px w-44" style={{ background: color }} />
    </div>
  );
}

/**
 * 장면 배경 — 방송인이 고른 종류·세기대로 그린다(경기 중 점수판은 StageFrame 을 쓰지 않아 항상 투명).
 * 세기(0~100)는 효과 레이어의 불투명도에 곱한다. 50 이 예전 기본 모습이다.
 */
export function StageBackground({ accent }: { accent: string }) {
  const { settings } = useBroadcastLook();
  const { type, intensity } = settings.background;
  const k = intensity / 50; // 1 = 예전 기본 세기
  const fx = (value: number) => Math.min(1, value * k);

  // 애니메이션 정의를 배경이 직접 들고 다닌다 — 경매판처럼 StageFrame 밖에서 써도 돌게
  if (type === "transparent") return <style>{broadcastBgCss}</style>;

  if (type === "studio" || type === "technical" || type === "image") {
    return (
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
        style={{
          background:
            type === "studio"
              ? "linear-gradient(125deg, #171a20, #0b0d12 60%)"
              : type === "technical"
                ? "linear-gradient(115deg, #101a23 0%, #101a23 27%, #0a1017 27%, #0a1017 74%, #17202a 74%)"
                : "#070810",
        }}
      >
        <style>{broadcastBgCss}</style>
        {type === "image" && settings.background.imageUrl && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={settings.background.imageUrl}
              alt=""
              className="absolute inset-0 h-full w-full"
              style={{ objectFit: settings.background.imageFit ?? "cover" }}
            />
            <div
              className="absolute inset-0 bg-black"
              style={{ opacity: (settings.background.imageDim ?? 40) / 100 }}
            />
          </>
        )}
        {type === "studio" && (
          <div className="absolute inset-0" style={{ opacity: fx(1) }}>
            <BackgroundMotion type="studio" />
            <div className="absolute inset-[4%] border border-white/[0.07]" />
            {[
              "top-[4%] left-[4%] border-l border-t",
              "top-[4%] right-[4%] border-r border-t",
              "bottom-[4%] left-[4%] border-l border-b",
              "bottom-[4%] right-[4%] border-r border-b",
            ].map((position) => (
              <div
                key={position}
                className={`absolute h-[5%] w-[3%] border-white/35 ${position}`}
              />
            ))}
          </div>
        )}
        {type === "technical" && (
          <div className="absolute inset-0" style={{ opacity: fx(1) }}>
            <BackgroundMotion type="technical" />
            <div
              className="absolute inset-0 opacity-[0.06]"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(0deg, transparent 0px, transparent 47px, #a6bed5 48px)",
              }}
            />
            <div className="absolute -top-[20%] left-[23%] h-[140%] w-px rotate-[25deg] bg-white/15" />
            <div className="absolute -top-[20%] right-[23%] h-[140%] w-px rotate-[25deg] bg-white/15" />
          </div>
        )}
      </div>
    );
  }

  const base =
    type === "solid" || type === "grain" || type === "particles"
      ? "#070810"
      : "linear-gradient(135deg, #061018 0%, #070812 45%, #120816 100%)";

  return (
    <div
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      style={{ background: base }}
    >
      <style>{broadcastBgCss}</style>
      {(type === "aurora" || type === "gradient") && (
        <div
          className="absolute -inset-[12%]"
          style={{
            animation:
              type === "aurora"
                ? "nexus-live-bg-pan 16s ease-in-out infinite"
                : undefined,
            opacity: fx(1),
            background: `radial-gradient(circle at 18% 20%, rgba(0,177,255,0.18), transparent 28%), radial-gradient(circle at 76% 28%, rgba(245,158,11,0.14), transparent 24%), radial-gradient(circle at 54% 82%, ${accent}2e, transparent 32%)`,
          }}
        />
      )}
      {type === "aurora" && (
        <>
          <div
            className="absolute inset-0"
            style={{
              opacity: fx(0.08),
              backgroundImage:
                "linear-gradient(rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.12) 1px, transparent 1px)",
              backgroundSize: "56px 56px",
            }}
          />
          <div
            className="absolute -inset-y-20 left-0 w-full"
            style={{
              animation: "nexus-live-scan 9s ease-in-out infinite",
              opacity: fx(1),
              background:
                "linear-gradient(100deg, transparent 0%, rgba(0,177,255,0.08) 36%, rgba(255,255,255,0.07) 50%, rgba(245,158,11,0.06) 64%, transparent 100%)",
            }}
          />
        </>
      )}
      {type === "grain" && (
        <div className="film-grain" style={{ opacity: fx(1) }} />
      )}
      {type === "particles" && (
        <StageParticles accent={accent} opacity={fx(0.9)} />
      )}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,transparent_0%,rgba(0,0,0,0.42)_72%,rgba(0,0,0,0.72)_100%)]" />
    </div>
  );
}

/** 떠다니는 입자 — 위치·속도는 고정 표로 둬서 다시 그려도 튀지 않는다 */
const PARTICLES = Array.from({ length: 36 }, (_, i) => ({
  left: (i * 37) % 100,
  size: 2 + ((i * 7) % 4),
  duration: 14 + ((i * 11) % 16),
  delay: -((i * 13) % 20),
  drift: ((i % 5) - 2) * 18,
}));

function StageParticles({
  accent,
  opacity,
}: {
  accent: string;
  opacity: number;
}) {
  return (
    <div className="absolute inset-0" style={{ opacity }}>
      {PARTICLES.map((p, i) => (
        <span
          key={i}
          className="absolute bottom-[-12px] rounded-full"
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.size,
            background: i % 3 === 0 ? accent : "rgba(255,255,255,0.7)",
            boxShadow: `0 0 ${p.size * 3}px ${i % 3 === 0 ? accent : "rgba(255,255,255,0.5)"}`,
            animation: `nexus-particle-rise ${p.duration}s linear ${p.delay}s infinite`,
            ["--drift" as any]: `${p.drift}px`,
          }}
        />
      ))}
    </div>
  );
}

export function StageFrame({
  children,
  accent,
  showTopRule = true,
}: {
  children: ReactNode;
  accent: string;
  showTopRule?: boolean;
}) {
  return (
    <div className="relative h-full w-full overflow-hidden text-white">
      <style>{broadcastBgCss}</style>
      <StageBackground accent={accent} />
      {showTopRule && (
        <div
          className="absolute left-24 right-24 top-24 z-10 h-px"
          style={{
            background: `linear-gradient(90deg, transparent, ${accent}aa, transparent)`,
          }}
        />
      )}
      <div className="absolute bottom-28 left-24 right-24 z-10 h-px bg-white/8" />
      <div className="relative z-10 h-full w-full">{children}</div>
    </div>
  );
}

export function IdleScene({ snapshot }: { snapshot: any }) {
  const accent = accentOf(snapshot);
  const theme = snapshot?.theme;
  const { settings, logo, mark } = useBroadcastLook();
  const title = theme?.clanName || snapshot?.streamer?.name || "NEXUS";

  return (
    <StageFrame accent={accent}>
      <div className="flex h-full w-full items-center px-28">
        <div className="w-full max-w-[1320px]">
          <div className="mb-8 flex items-center gap-5">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logo}
                alt=""
                className="h-16 w-16 rounded-sm object-cover"
              />
            ) : (
              <div
                className="flex h-16 w-16 items-center justify-center border-y text-2xl font-black"
                style={{ borderColor: accent }}
              >
                {mark}
              </div>
            )}
            <div>
              <HudLabel color={accent}>NEXUS LIVE</HudLabel>
              <p className="mt-2 text-2xl font-black text-white/72">{title}</p>
            </div>
          </div>
          <HudRule color={accent} />
          <h1 className="text-[86px] font-black leading-[0.96] tracking-normal text-white">
            {settings.pauseText.title ?? "곧 방송을 시작합니다"}
          </h1>
          {(settings.pauseText.subtitle ??
            (settings.show.englishLabels ? "Standby" : null)) && (
            <p
              className={`mt-8 text-2xl font-black text-white/36 ${
                settings.pauseText.subtitle ? "" : "uppercase tracking-[0.34em]"
              }`}
            >
              {settings.pauseText.subtitle ?? "Standby"}
            </p>
          )}
        </div>
      </div>
    </StageFrame>
  );
}

/** 경기 사이 휴식(브레이크) 화면 — 대기(Idle)와 구분되는 별도 장면. */
export function BreakScene({ snapshot }: { snapshot: any }) {
  const accent = accentOf(snapshot);
  const theme = snapshot?.theme;
  const { settings, logo, mark } = useBroadcastLook();
  const title = theme?.clanName || snapshot?.room?.name || "NEXUS";

  return (
    <StageFrame accent={accent}>
      <div className="flex h-full w-full items-center px-28">
        <div className="w-full max-w-[1320px]">
          <div className="mb-8 flex items-center gap-5">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logo}
                alt=""
                className="h-16 w-16 rounded-sm object-cover"
              />
            ) : (
              <div
                className="flex h-16 w-16 items-center justify-center border-y text-2xl font-black"
                style={{ borderColor: accent }}
              >
                {mark}
              </div>
            )}
            <div>
              <HudLabel color={accent}>BREAK TIME</HudLabel>
              <p className="mt-2 text-2xl font-black text-white/72">{title}</p>
            </div>
          </div>
          <HudRule color={accent} />
          <h1 className="text-[86px] font-black leading-[0.96] tracking-normal text-white">
            {settings.pauseText.title ?? "잠시 후 계속됩니다"}
          </h1>
          {(settings.pauseText.subtitle ??
            (settings.show.englishLabels ? "Be Right Back" : null)) && (
            <p
              className={`mt-8 text-2xl font-black text-white/36 ${
                settings.pauseText.subtitle ? "" : "uppercase tracking-[0.34em]"
              }`}
            >
              {settings.pauseText.subtitle ?? "Be Right Back"}
            </p>
          )}
          <BreakCountdown
            endsAt={snapshot?.broadcast?.breakEndsAt ?? null}
            accent={accent}
          />
        </div>
      </div>
    </StageFrame>
  );
}

/**
 * 휴식 카운트다운 — 조작 패널에서 "휴식 N분"을 누르면 서버가 종료 시각을 저장한다.
 * 0이 되면 "곧 재개합니다"로 바뀌고, 장면은 방송인이 직접 넘긴다(자동 전환하지 않는다).
 */
function BreakCountdown({
  endsAt,
  accent,
}: {
  endsAt: string | null;
  accent: string;
}) {
  const target = endsAt ? Date.parse(endsAt) : NaN;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!Number.isFinite(target)) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [target]);
  if (!Number.isFinite(target)) return null;
  const left = Math.max(0, Math.ceil((target - now) / 1000));
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return (
    <div className="mt-12 flex items-end gap-6">
      {left > 0 ? (
        <>
          <span className="pb-3 text-2xl font-black text-white/50">
            재개까지
          </span>
          <span
            className="text-[120px] font-black tabular-nums leading-none"
            style={{ color: accent }}
          >
            {mm}:{ss}
          </span>
        </>
      ) : (
        <span
          className="text-[64px] font-black leading-none"
          style={{ color: accent }}
        >
          곧 재개합니다
        </span>
      )}
    </div>
  );
}

/** 대기실 머리글에 적는 진행 방식 이름 */
const WAITING_MODE_LABEL: Record<string, string> = {
  AUCTION: "경매",
  SNAKE_DRAFT: "스네이크 드래프트",
  AUTO_BALANCE: "자동 밸런스",
  MANUAL_TEAM: "자유 팀 선택",
};

/** 참가자 카드가 들어가는 칸(px) — 1920×1080 무대에서 머리글과 아래 준비 현황 줄을 뺀 자리 */
const WAITING_AREA = { w: 1728, h: 660 };
/** 작은 방에서 카드가 지나치게 커지지 않게 — 10명 방이 1.5배다 */
const WAITING_MAX_SCALE = 1.5;

/** 방송 카드는 눌러도 아무 일 없다 — 로비 카드의 조작 버튼(친구 추가·강퇴·티어 조정)과 호버 프로필을 끈다 */
const waitingNoop = () => {};
const WAITING_CARD_PROPS = {
  isCurrentUserHost: false,
  isSelf: false,
  isFriend: true,
  isSent: false,
  addingFriend: null,
  setHoveredPlayer: waitingNoop,
  scheduleHoverClose: waitingNoop,
  cancelHoverClose: waitingNoop,
  handleAddFriend: waitingNoop,
  setKickTarget: waitingNoop,
};

/**
 * 방송 스냅샷의 참가자를 로비 카드가 읽는 모양으로 바꾼다.
 *
 * 로비 카드는 라이엇 계정이 있으면 롤 닉네임을, 없으면 사이트 닉네임을 적는다. 방송 화면은 방송인이 고른
 * 「선수 이름」 설정(닉네임 / Riot ID / 둘 다)을 따라야 하므로, 두 자리 모두에 이미 고른 이름을 넣어 보낸다.
 */
function toWaitingCardParticipant(participant: any, displayName: string) {
  const mainRole: string | null = participant.mainRole ?? null;
  const roleTier = participant.mainRoleTier ?? null;
  // 라이엇 계정을 연결하지 않은 사람은 티어·라인 줄 없이 이름만 나온다
  const linked = Boolean(
    participant.gameName || participant.tier || mainRole || participant.subRole,
  );
  return {
    id: participant.userId,
    userId: participant.userId,
    username: displayName,
    avatar: participant.avatar ?? null,
    isReady: participant.isReady === true,
    isHost: participant.isHost === true,
    riotAccount: linked
      ? {
          gameName: displayName,
          tier: participant.tier ?? null,
          rank: participant.rank ?? null,
          mainRole,
          subRole: participant.subRole ?? null,
          // 카드는 주 라인 티어를 먼저 쓰고, 없으면 솔로랭크 티어를 쓴다(로비와 같다)
          roleTiers:
            mainRole && roleTier?.tier
              ? [
                  {
                    role: mainRole,
                    tier: roleTier.tier,
                    rank: roleTier.rank ?? "",
                  },
                ]
              : [],
          // 방장이 조정한 티어면 카드가 「방장 조정」을 붙인다
          hostAdjustedRoles:
            mainRole && roleTier?.adjustedByHost ? [mainRole] : [],
        }
      : null,
  };
}

/**
 * 대기실 — 사이트 방 대기실(로비)의 참가자 카드를 그대로 쓴다(사용자 결정 2026-12-27).
 *
 * 예전 화면은 82px 제목 아래에 이름 칸을 빽빽하게 깔았고, 칸마다 왼쪽 색 막대를 달았다
 * ("너무 빽빽하다 · 다른 장면과 안 맞는다"는 지적). 지금은
 * - 머리글을 팀 확정·경기 소개 같은 다른 장면과 같은 자리·크기로 맞추고
 * - 정원만큼 자리를 깔아 들어온 사람부터 로비 카드(카드 장식·아바타 장식·닉네임 글꼴·준비 테이프)로 채우고
 * - 쪽 넘김 없이 전원을 한 화면에 넣는다. 카드는 실제 크기로 그린 뒤 자리 수에 맞춰 통째로 줄인다.
 *
 * 41명이 넘는 방은 로비와 같은 규칙(portraitCardSize)으로 한 줄짜리 작은 카드를 쓴다 —
 * 세로 카드를 100장 깔면 이름이 8px 밑으로 내려가 읽을 수 없다.
 */
export function WaitingScene({ snapshot }: { snapshot: any }) {
  const accent = accentOf(snapshot);
  const { settings } = useBroadcastLook();
  // 관리자가 추가한 꾸미기 상품의 그림 정의가 들어오면 다시 그린다(테두리 유무로 칸 여백을 정한다)
  useCosmeticCatalog();
  const room = snapshot?.room ?? {};
  const participants: any[] = room.participants ?? [];
  const count = room.participantCount ?? participants.length;
  const max = room.maxParticipants ?? 10;
  const left = Math.max(0, max - count);
  const readyCount = participants.filter((p) => p.isReady).length;
  // 정원만큼 자리를 깐다 — 빈 자리가 보여야 몇 명이 더 와야 하는지 읽힌다
  const slots = Math.max(max, participants.length);
  const size = portraitCardSize(slots);
  const cell = size === "lg" ? WAITING_CARD_CELL : WAITING_ROW_CELL;
  const grid = fitWaitingGrid(slots, cell, WAITING_AREA, WAITING_MAX_SCALE);

  const renderSlot = (index: number) => {
    const participant = participants[index];
    if (!participant) {
      return (
        <div
          key={`empty-${index}`}
          className="flex items-center justify-center"
          style={{ width: cell.w, height: cell.h }}
        >
          {/* 빈 자리도 테두리 없는 카드와 같은 크기로(바깥 틀 3px 만큼 들여서) */}
          <div style={{ width: size === "lg" ? cell.w - 6 : cell.w }}>
            <EmptyPortraitSlot size={size} index={index + 1} />
          </div>
        </div>
      );
    }
    const cosmetics = participant.cosmetics ?? null;
    const displayName =
      playerDisplayName(participant, settings.nameDisplay) || "대기자";
    // 카드 테두리 상품은 카드 바깥에 3px 틀을 두른다. 테두리가 없는 카드는 그만큼 들여 그려 그림 크기를 맞춘다
    const framed =
      size === "lg" && Boolean(findCosmetic(cosmetics?.CARD_FRAME));
    return (
      <div
        key={participant.userId ?? index}
        className="relative flex items-center justify-center"
        style={{ width: cell.w, height: cell.h }}
      >
        <div style={{ width: size === "lg" && !framed ? cell.w - 6 : cell.w }}>
          <PortraitParticipantCard
            {...WAITING_CARD_PROPS}
            p={toWaitingCardParticipant(participant, displayName)}
            size={size}
            frameCode={cosmetics?.CARD_FRAME ?? null}
            avatarFrameCode={cosmetics?.AVATAR_FRAME ?? null}
            nameStyleCode={cosmetics?.NAME_STYLE ?? null}
            nameTint={cosmetics?.nameTint ?? null}
          />
        </div>
        {/* 팀장 — 로비 카드에는 없는 표시라 카드 왼쪽 위에 얹는다(팀장을 미리 정한 방) */}
        {participant.isCaptain && size === "lg" && (
          <span
            className="absolute left-3 top-3 z-30 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-black text-black"
            style={{ background: accent }}
          >
            팀장
          </span>
        )}
      </div>
    );
  };

  return (
    <StageFrame accent={accent}>
      <div className="flex h-full w-full flex-col px-24 pb-36 pt-16">
        {/* 머리글 — 다른 장면(팀 확정·경기 소개)과 같은 자리·크기 */}
        <div className="flex items-end justify-between gap-8">
          <div className="min-w-0">
            <HudLabel color={accent}>WAITING ROOM</HudLabel>
            <p className="mt-2 truncate text-5xl font-black">
              {room.name ?? "내전 대기 중"}
            </p>
          </div>
          <div className="flex flex-shrink-0 items-end gap-10 text-right">
            <div>
              <p className="whitespace-nowrap text-[11px] font-black tracking-[0.16em] text-white/35">
                진행 방식
              </p>
              <p className="whitespace-nowrap text-3xl font-black text-white/60">
                {WAITING_MODE_LABEL[room.teamMode] ?? "내전"}
              </p>
            </div>
            <div>
              <p className="whitespace-nowrap text-[11px] font-black tracking-[0.16em] text-white/35">
                {left > 0 ? `${left}자리 남음` : "정원 마감"}
              </p>
              <p
                className="whitespace-nowrap text-4xl font-black tabular-nums"
                style={{ color: accent }}
              >
                {count}
                <span className="text-white/35"> / {max}</span>
              </p>
            </div>
          </div>
        </div>
        <HudRule color={accent} />

        {/* 참가자 카드 — 실제 크기로 그린 격자를 통째로 줄인다. 바깥 상자는 줄인 뒤 크기만큼만 자리를 차지한다 */}
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <div
            style={{
              width: grid.width * grid.scale,
              height: grid.height * grid.scale,
            }}
          >
            {/* dark — 카드 색은 사이트 테마 변수를 쓴다. 방송 화면은 보는 브라우저의 테마와 상관없이 어두운 카드로 고정한다 */}
            <div
              className="dark flex flex-wrap content-start justify-center"
              style={{
                width: grid.width,
                height: grid.height,
                gap: cell.gap,
                transform: `scale(${grid.scale})`,
                transformOrigin: "top left",
              }}
            >
              {Array.from({ length: slots }, (_, index) => renderSlot(index))}
            </div>
          </div>
        </div>

        {/* 준비 현황 — 초록 테이프가 붙은 카드가 몇 장인지 숫자로도 */}
        <p className="mt-3 whitespace-nowrap text-xl font-black text-white/55">
          준비{" "}
          <span className="tabular-nums text-emerald-300">{readyCount}</span>
          <span className="tabular-nums text-white/35"> / {max}</span>
        </p>
      </div>
    </StageFrame>
  );
}

export function AuctionScene({ snapshot }: { snapshot: any }) {
  const accent = accentOf(snapshot);
  const teams: any[] = snapshot?.teams ?? [];

  return (
    <StageFrame accent={accent}>
      <div className="flex h-full w-full flex-col px-24 py-24">
        <div className="mb-8 flex items-end justify-between">
          <div>
            <HudLabel color={accent}>AUCTION DRAFT</HudLabel>
            <h1 className="mt-3 text-6xl font-black text-white">경매 진행</h1>
          </div>
          <p className="max-w-[720px] truncate text-right text-2xl font-black text-white/54">
            {snapshot?.room?.name ?? ""}
          </p>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-2 content-center gap-x-12 gap-y-5 xl:grid-cols-4">
          {teams.map((team, index) => {
            const teamColor = team.color || accent;
            const budget = team.remainingBudget ?? team.remainingGold ?? 0;
            const members = team.members ?? [];
            return (
              <div
                key={team.id ?? index}
                className="min-w-0 border-t border-white/12 px-1 py-5"
              >
                <div className="mb-4 flex items-center gap-3">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ background: teamColor }}
                  />
                  <p className="min-w-0 flex-1 truncate text-2xl font-black text-white">
                    <TeamName team={team} />
                  </p>
                </div>
                <p className="mb-4 text-xl font-black tabular-nums text-amber-300">
                  {Number(budget).toLocaleString()}G
                </p>
                <div className="grid gap-1.5">
                  {members.slice(0, 5).map((member: any) => (
                    <div
                      key={member.userId ?? member.id ?? member.username}
                      className="grid grid-cols-[minmax(0,1fr)_64px] gap-2 text-sm font-bold text-white/72"
                    >
                      <span className="truncate">
                        <PlayerName player={member} fallback="-" />
                      </span>
                      <span className="text-right text-white/34">
                        {member.soldPrice != null ? `${member.soldPrice}G` : ""}
                      </span>
                    </div>
                  ))}
                  {members.length === 0 && (
                    <p className="text-sm font-bold text-white/26">영입 대기</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </StageFrame>
  );
}

// 롤 관전 오버레이용: 상단 게임 점수창 양옆에 붙는 팀 플랭크
function MatchFlank({
  team,
  side,
  score,
  win,
  lose,
  align,
}: {
  team: any;
  side: "BLUE" | "RED";
  score: number;
  win: boolean;
  lose: boolean;
  align: "left" | "right";
}) {
  const look = useBroadcastLook();
  const teamColor = sideColor(
    look,
    side === "BLUE" ? "blue" : "red",
    team?.color,
  );
  const right = align === "right";

  const scoreEl = (
    <span
      className="text-[64px] font-black tabular-nums leading-none"
      style={{ color: win ? teamColor : "#FFFFFF" }}
    >
      {score}
    </span>
  );
  const info = (
    <div className={right ? "min-w-0 text-right" : "min-w-0 text-left"}>
      <div
        className="flex items-center gap-2"
        style={{ justifyContent: right ? "flex-end" : "flex-start" }}
      >
        <span className="text-[11px] font-black uppercase tracking-[0.34em] text-white/45">
          {side} SIDE
        </span>
        {win && (
          <span
            className="text-[11px] font-black uppercase tracking-[0.24em]"
            style={{ color: teamColor }}
          >
            WIN
          </span>
        )}
      </div>
      <p className="max-w-[440px] truncate text-[34px] font-black leading-tight text-white">
        <TeamName team={team} fallback="미정" />
      </p>
    </div>
  );

  return (
    <div
      className="flex items-center gap-5 transition-all duration-500"
      style={{
        opacity: lose ? 0.45 : 1,
        filter: lose ? "grayscale(0.65)" : "none",
      }}
    >
      {right ? (
        <>
          {info}
          {scoreEl}
        </>
      ) : (
        <>
          {scoreEl}
          {info}
        </>
      )}
    </div>
  );
}

export function MatchScene({ snapshot }: { snapshot: any }) {
  const match = snapshot?.match;
  const accent = accentOf(snapshot);

  if (!match) {
    return (
      <StageFrame accent={accent} showTopRule={false}>
        <div className="flex h-full w-full items-center justify-center">
          <p className="text-4xl font-black uppercase tracking-widest text-white/30">
            No Live Match
          </p>
        </div>
      </StageFrame>
    );
  }

  const done = match.status === "COMPLETED";
  const blueWin = done && match.winnerId && match.winnerId === match.blue?.id;
  const redWin = done && match.winnerId && match.winnerId === match.red?.id;
  // 시리즈 스코어 필드가 있으면 사용, 없으면 승패 기반 폴백
  const blueScore = match.blueScore ?? (blueWin ? 1 : 0);
  const redScore = match.redScore ?? (redWin ? 1 : 0);

  return (
    // 롤 관전 위에 합성되는 오버레이라 배경 없이 투명하게 띄운다.
    <div className="relative h-full w-full text-white">
      {/* 상단: 게임 점수창 양옆 플랭킹 — 중앙(게임 점수·타이머)은 비운다 */}
      <div className="absolute inset-x-0 top-7 flex justify-center">
        <div className="flex items-center gap-[600px]">
          <MatchFlank
            team={match.blue}
            side="BLUE"
            score={blueScore}
            win={!!blueWin}
            lose={!!redWin}
            align="right"
          />
          <MatchFlank
            team={match.red}
            side="RED"
            score={redScore}
            win={!!redWin}
            lose={!!blueWin}
            align="left"
          />
        </div>
      </div>

      {/* 다른 경기 속보 — 미니맵 위에서 잠깐 떴다 사라진다 */}
      <SideResultBanner result={snapshot?.sideResult} />

      {/*
        경기 중 오버레이는 양옆 플랭킹(팀명 + 세트 스코어)만 남긴다.
        상단 중앙에 라운드/Match/Live 캡션이 있었는데, 롤 자체 점수창 바로 아래에
        붙어 관전 화면을 가렸다. 이 씬에서는 하단 바(LowerThird)도 띄우지 않으므로
        (page.tsx 의 persistent 참고) 화면을 최대한 비워 두는 쪽이 맞다.
      */}
    </div>
  );
}

/**
 * 다른 경기 결과 속보.
 *
 * 여러 경기가 동시에 도는 대진에서, 한 경기를 중계하는 동안 다른 경기가 먼저
 * 끝나면 시청자는 알 길이 없었다. 야구 중계에서 한쪽에 잠깐 떴다 사라지는
 * 배너처럼, 끝난 직후에만 오른쪽에서 밀려 들어왔다 같은 쪽으로 빠진다.
 *
 * 자리는 미니맵 바로 위다. 1920×1080 기준 미니맵이 아래 340px 안쪽을 차지하고,
 * 그 위는 관전 화면에서 비어 있어 인게임 정보를 가리지 않는다.
 */
function SideResultBanner({ result }: { result?: any }) {
  const hideAt: number | undefined = result?.hideAt;
  // 새 속보(hideAt·id 가 바뀜)가 오면 다시 보이는 상태로 — 예전엔 효과에서 되돌렸다
  // (react-hooks/set-state-in-effect)
  const bannerKey = `${hideAt}:${result?.id}`;
  const [leaving, setLeaving] = useResetOn(false, bannerKey);
  const [gone, setGone] = useResetOn(false, bannerKey);

  useEffect(() => {
    if (!hideAt) return;

    // 나가는 애니메이션(450ms)을 먼저 돌리고 실제로 걷는다.
    const outAt = hideAt - Date.now() - 450;
    const leaveTimer = setTimeout(() => setLeaving(true), Math.max(0, outAt));
    const goneTimer = setTimeout(
      () => setGone(true),
      Math.max(0, hideAt - Date.now()),
    );
    return () => {
      clearTimeout(leaveTimer);
      clearTimeout(goneTimer);
    };
  }, [hideAt, result?.id, setLeaving, setGone]);

  if (!result || gone) return null;

  const blue = result.blue;
  const red = result.red;
  const blueWon = result.winnerId && result.winnerId === blue?.id;
  const redWon = result.winnerId && result.winnerId === red?.id;
  const roundLabel =
    result.bracketRound ||
    (result.round != null ? `${result.round}라운드` : null);

  // 다전제면 세트 스코어(2-1)를, 단판이면 승패만 보여 준다.
  const isSeries = (result.bestOf ?? 1) > 1;
  const row = (team: any, won: boolean, score?: number) => (
    <div className="flex items-center gap-3">
      <span
        className="h-8 w-1 shrink-0 rounded-full"
        style={{ backgroundColor: team?.color ?? "rgba(255,255,255,0.35)" }}
      />
      <span
        className={
          won
            ? "min-w-0 flex-1 truncate text-[22px] font-black text-white"
            : "min-w-0 flex-1 truncate text-[22px] font-bold text-white/50"
        }
      >
        <TeamName team={team} fallback="TBD" />
      </span>
      {isSeries ? (
        <span
          className={
            won
              ? "shrink-0 text-[26px] font-black tabular-nums text-white"
              : "shrink-0 text-[26px] font-black tabular-nums text-white/45"
          }
        >
          {score ?? 0}
        </span>
      ) : (
        won && (
          <span className="shrink-0 rounded-md bg-white/90 px-2.5 py-0.5 text-[15px] font-black tracking-wider text-black">
            WIN
          </span>
        )
      )}
    </div>
  );

  return (
    <div
      className="pointer-events-none absolute bottom-[360px] right-10 w-[420px]"
      style={{
        animation: leaving
          ? "nexus-side-result-out 450ms ease-in both"
          : "nexus-side-result-in 520ms cubic-bezier(0.16, 1, 0.3, 1) both",
      }}
    >
      <div className="overflow-hidden rounded-l-xl border-y border-l border-white/15 bg-black/78 shadow-[0_20px_60px_rgba(0,0,0,0.5)] backdrop-blur-sm">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/[0.06] px-5 py-2">
          <span className="text-[13px] font-black uppercase tracking-[0.2em] text-white/70">
            다른 경기 종료
          </span>
          <span className="shrink-0 text-[13px] font-bold text-white/50">
            {roundLabel ? `${roundLabel} · ` : ""}
            Match {result.matchNumber ?? "-"}
            {isSeries ? ` · BO${result.bestOf}` : ""}
          </span>
        </div>
        <div className="space-y-2 px-5 py-4">
          {row(blue, !!blueWon, result.blueScore)}
          {row(red, !!redWon, result.redScore)}
        </div>
      </div>
    </div>
  );
}

export function MatchResultScene({ snapshot }: { snapshot: any }) {
  const match = snapshot?.match;
  const accent = accentOf(snapshot);
  if (!match) return <MatchScene snapshot={snapshot} />;

  const winner =
    match.winnerId === match.blue?.id
      ? match.blue
      : match.winnerId === match.red?.id
        ? match.red
        : null;
  const loser = winner?.id === match.blue?.id ? match.red : match.blue;
  const roundLabel =
    match.bracketRound ||
    (match.round != null ? `${match.round}라운드` : "경기");

  return (
    <StageFrame accent={winner?.color ?? accent}>
      {match.riot ? (
        // Riot 기록이 있는 판 — 승리 → 게임 흐름 → MVP → ACE → 스코어보드 순서로 재생
        <ResultSequence
          match={match}
          winner={winner}
          loser={loser}
          roundLabel={roundLabel}
          roomName={snapshot?.room?.name ?? null}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center px-24 text-center">
          <div style={{ animation: "nexus-result-rise 700ms ease-out both" }}>
            <HudLabel color={winner?.color ?? accent}>MATCH RESULT</HudLabel>
            <p className="mt-4 text-xl font-black uppercase tracking-[0.26em] text-white/40">
              {roundLabel}
              {match.matchNumber != null ? ` · MATCH ${match.matchNumber}` : ""}
            </p>
            <div className="mt-12 flex items-center justify-center gap-14">
              <div className="min-w-[520px] border-y border-white/18 py-10">
                <p className="text-sm font-black uppercase tracking-[0.34em] text-amber-300">
                  Winner
                </p>
                <h1
                  className="mt-5 truncate text-[82px] font-black leading-none"
                  style={{ color: winner?.color ?? accent }}
                >
                  <TeamName team={winner} fallback="결과 확인 중" />
                </h1>
                <div className="mt-8 flex justify-center -space-x-2">
                  {(winner?.members ?? []).slice(0, 5).map((member: any) => (
                    // 방송 토큰 스냅샷의 외부 아바타 URL을 그대로 표시한다.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={member.userId}
                      src={
                        member.avatar ||
                        "/images/placeholders/non-avatar-64.png"
                      }
                      alt=""
                      className="h-16 w-16 rounded-full border-2 border-[#05070d] object-cover"
                    />
                  ))}
                </div>
              </div>
              <div className="text-5xl font-black text-white/18">VS</div>
              <div className="min-w-[420px] py-10 opacity-45">
                <p className="text-sm font-black uppercase tracking-[0.34em] text-white/40">
                  Match Complete
                </p>
                <p className="mt-5 truncate text-[54px] font-black leading-none text-white">
                  <TeamName team={loser} fallback="상대 팀" />
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </StageFrame>
  );
}

const ROLE_ORDER = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
const ROLE_NAMES: Record<string, string> = {
  TOP: "TOP",
  JUNGLE: "JGL",
  MID: "MID",
  MIDDLE: "MID",
  ADC: "ADC",
  BOTTOM: "ADC",
  SUPPORT: "SUP",
  UTILITY: "SUP",
};

function roleKeyOf(member: any) {
  return normalizeRole(member?.assignedRole);
}

function introRosterOf(team: any) {
  const members: any[] = team?.members ?? [];
  const byRole = new Map<string, any>();
  const unassigned: any[] = [];
  for (const member of members) {
    const role = roleKeyOf(member);
    if (role && ROLE_ORDER.includes(role) && !byRole.has(role)) {
      byRole.set(role, member);
    } else {
      unassigned.push(member);
    }
  }
  return ROLE_ORDER.map((role) => ({
    role,
    member: byRole.get(role) ?? unassigned.shift(),
  }));
}

function MatchIntroTeam({
  team,
  side,
  badges,
}: {
  team: any;
  side: "left" | "right";
  /** 선수별 랭킹 순위·칭찬 (스냅샷 match.badges) */
  badges?: Record<string, any>;
}) {
  const look = useBroadcastLook();
  const roster = introRosterOf(team);
  const color = sideColor(look, side === "left" ? "blue" : "red", team?.color);

  return (
    <section className="min-w-0">
      <div className="flex items-end justify-between gap-4">
        <div
          className={
            side === "right"
              ? "order-2 min-w-0 text-right"
              : "min-w-0 text-left"
          }
        >
          <p className="text-xs font-black uppercase tracking-[0.3em] text-white/36">
            {side === "left" ? "Blue Side" : "Red Side"}
          </p>
          <h2
            className="mt-2 truncate text-[42px] font-black leading-none"
            style={{ color }}
          >
            <TeamName team={team} fallback="팀 미정" />
          </h2>
        </div>
        {team?.balanceTotal != null && (
          <div
            className={side === "right" ? "order-1 text-left" : "text-right"}
          >
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-white/34">
              Team Score
            </p>
            <p
              className="mt-1 text-2xl font-black tabular-nums"
              style={{ color }}
            >
              {Number(team.balanceTotal).toFixed(1)}
            </p>
          </div>
        )}
      </div>
      {/* 한 장의 판 안에 5줄 — 줄 사이는 가는 구분선 하나만. 예전엔 줄마다 위아래 테두리가 있어
          줄 사이에 선이 두 줄씩 겹쳤다(2026-11-06 운영자 피드백). 바깥쪽 끝에 팀 색 띠. */}
      <div
        className="mt-5 overflow-hidden rounded-xl bg-black/40 ring-1 ring-white/[0.07]"
        style={{
          boxShadow: `inset ${side === "left" ? "4px" : "-4px"} 0 0 ${color}`,
        }}
      >
        {roster.map(({ role, member }, index) => (
          <div
            key={role}
            className={`grid h-[96px] items-center gap-4 px-6 ${
              index > 0 ? "border-t border-white/[0.06]" : ""
            } ${
              side === "left"
                ? "grid-cols-[54px_64px_minmax(0,1fr)]"
                : "grid-cols-[minmax(0,1fr)_64px_54px] text-right"
            }`}
            style={{
              animation: `nexus-roster-in-${side} 520ms ease-out ${220 + index * 360}ms both`,
            }}
          >
            {side === "left" ? (
              <>
                <IntroRole role={role} />
                <IntroAvatar member={member} color={color} />
                <IntroMember
                  member={member}
                  role={role}
                  side={side}
                  badge={member ? badges?.[member.userId] : undefined}
                />
              </>
            ) : (
              <>
                <IntroMember
                  member={member}
                  role={role}
                  side={side}
                  badge={member ? badges?.[member.userId] : undefined}
                />
                <IntroAvatar member={member} color={color} />
                <IntroRole role={role} />
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function IntroRole({ role }: { role: string }) {
  return (
    <div className="flex flex-col items-center gap-1">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={getRoleIcon(role) ?? undefined}
        alt=""
        className="h-5 w-5 brightness-0 invert opacity-70"
      />
      <span className="text-[10px] font-black tracking-[0.12em] text-white/48">
        {ROLE_NAMES[role]}
      </span>
    </div>
  );
}

function IntroAvatar({ member, color }: { member?: any; color?: string }) {
  return (
    // 방송 토큰 스냅샷의 외부 아바타 URL을 그대로 표시한다.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={member?.avatar || "/images/placeholders/non-avatar-64.png"}
      alt=""
      className="h-14 w-14 rounded-full object-cover"
      style={{ boxShadow: `0 0 0 2px ${color ?? "rgba(255,255,255,0.16)"}99` }}
    />
  );
}

function IntroMember({
  member,
  role,
  side,
  badge,
}: {
  member?: any;
  role: string;
  side: "left" | "right";
  badge?: {
    rank: number | null;
    score: number | null;
    commendations: number;
    topTag: string | null;
  };
}) {
  const { settings, accent } = useBroadcastLook();
  const showBadge = settings.show.playerBadges && badge;
  const preferences = (member?.championPreferences ?? [])
    .filter((item: any) => normalizeRole(item.role) === role)
    .sort((a: any, b: any) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .slice(0, 5);

  return (
    <div className="min-w-0">
      <div
        className={`flex min-w-0 items-center gap-2 ${side === "right" ? "justify-end" : ""}`}
      >
        <p className="truncate text-xl font-black text-white">
          <PlayerName player={member} fallback="미정" />
        </p>
        <span className="shrink-0 text-[11px] font-bold uppercase text-white/42">
          {member?.tier ?? "UNRANKED"}
        </span>
        {member?.lineScore != null && (
          <span className="shrink-0 text-sm font-black tabular-nums text-white/72">
            {Number(member.lineScore).toFixed(1)}
          </span>
        )}
        {/* 랭킹 순위·칭찬 — 사이트 랭킹·칭찬과 같은 값 */}
        {showBadge && badge.rank != null && (
          <span
            className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-black tabular-nums"
            style={{ background: `${accent}33`, color: "#fff" }}
          >
            랭킹 #{badge.rank}
          </span>
        )}
        {showBadge && badge.commendations > 0 && (
          <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-black text-white/80">
            칭찬 {badge.commendations}
            {badge.topTag ? ` · ${commendationTagLabel(badge.topTag)}` : ""}
          </span>
        )}
      </div>
      <div
        className={`mt-2 flex h-7 items-center gap-1.5 ${side === "right" ? "justify-end" : ""}`}
      >
        {preferences.length > 0
          ? preferences.map((preference: any, index: number) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${preference.championId}-${index}`}
                src={getChampionIconUrl(preference.championId)}
                alt=""
                className="h-7 w-7 rounded-full border border-white/18 object-cover"
              />
            ))
          : null}
      </div>
    </div>
  );
}

/** TEMPVAR 시안 비교용 — 주소의 iv 값으로 구성을 바꾼다(고른 뒤 지운다) */
function useIntroVariant() {
  const search = useSyncExternalStore(
    () => () => {},
    () => window.location.search,
    () => "",
  );
  const v = new URLSearchParams(search).get("iv") ?? "0";
  return {
    art: v === "1" || v === "3",
    duel: v === "2" || v === "3",
    // 덜어 낸 구성 — 이름 · 티어 · 주 챔피언 그림만(5 는 라인 점수 하나 더)
    lean: ["4", "5", "6", "7"].includes(v),
    // 8·9 — 선호 챔피언을 크게, 대신 세 개를 나란히 놓고 「선호 챔피언」이라고 적는다(픽 한 장으로 안 읽히게)
    bigPref: v === "8" ? "icons" : v === "9" ? "slices" : null,
    // 판을 새로 짠 구성 — a: 카드 두 줄(위 블루 · 아래 레드), b: 세로 카드 열 장
    // c: a 와 같은 두 줄 배치에 카드만 사이트 로비 카드(대기실 장면과 같은 카드)로
    // d · e: 롤 로딩 화면처럼 세로로 긴 카드 — d 는 프로필 사진, e 는 선호 1순위 챔피언 그림
    layout:
      v === "a"
        ? "rows"
        : v === "b"
          ? "tall"
          : v === "c"
            ? "lobby"
            : v === "d" || v === "e" || v === "f"
              ? "loading"
              : v === "g" || v === "i"
                ? "bold"
                : v === "h"
                  ? "minimal"
                  : null,
    // f: 같은 세로 카드에 사이트 프로필(둥근 사진 · 아바타 장식 · 닉네임 글꼴 · 프로필 배경)을 그대로
    loadingArt: v === "e" ? "champion" : v === "f" ? "profile" : "avatar",
    // i: g 의 카드 바탕을 팀 색으로 통일하고(어느 줄이 어느 팀인지 색으로 읽히게) 뒤에 비치던 라인 아이콘을 뺀다
    boldTeamTint: v === "i",
    leanScore: v === "5",
    // 6·7 — 큰 챔피언 그림 없이(픽으로 오해할 수 있다). 7 은 「선호」 라벨을 붙인 작은 아이콘
    plain: v === "6" || v === "7",
    prefIcons: v === "7",
  };
}

/** 선호 챔피언 번호(또는 열쇠) → 큰 그림 주소. 밴픽 장면과 같은 가운데 맞춤 그림 */
function introArtUrl(championId: unknown) {
  const raw = String(championId ?? "").trim();
  if (!raw) return null;
  const key = /^\d+$/.test(raw) ? CHAMPION_ID_TO_KEY[Number(raw)] : raw;
  return key
    ? `https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${key}_0.jpg`
    : null;
}

/**
 * 경기 소개의 한 라인 한쪽 선수 — 경기 결과 스코어보드(ResultSequence 의 LanePlayer)와 같은 틀.
 * 왼쪽(블루)은 바깥→가운데 순서, 오른쪽(레드)은 거울처럼 뒤집는다.
 *   아바타 · [이름 / 선호 챔피언 · 랭킹 · 칭찬] · 티어 · 라인 점수
 */
function IntroLanePlayer({
  member,
  role,
  side,
  color,
  badge,
  ahead,
  scorePct,
}: {
  member?: any;
  role: string;
  side: "left" | "right";
  color: string;
  badge?: {
    rank: number | null;
    score: number | null;
    commendations: number;
    topTag: string | null;
  };
  /** 이 라인에서 상대보다 점수가 높은가 */
  ahead: boolean;
  /** 점수 막대 길이(%) */
  scorePct: number;
}) {
  const { settings, accent } = useBroadcastLook();
  const { art, duel, lean, leanScore, plain, prefIcons, bigPref } =
    useIntroVariant();
  const left = side === "left";
  if (!member) {
    return (
      <div
        className={`flex items-center rounded-xl bg-black/20 px-5 text-xl font-black text-white/30 ${
          left ? "" : "justify-end"
        }`}
      >
        미정
      </div>
    );
  }

  const showBadge = settings.show.playerBadges && badge;
  const tier = tierBadge(member.tier, member.rank);
  const preferences = (member.championPreferences ?? [])
    .filter((item: any) => normalizeRole(item.role) === role)
    .sort((a: any, b: any) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .slice(0, 5);
  const artUrl = art ? introArtUrl(preferences[0]?.championId) : null;

  if (bigPref) {
    // 선호 챔피언을 크게 — 한 장이 아니라 세 개를 나란히, 「선호 챔피언」 글자와 함께.
    // 밴픽 장면(선수당 큰 그림 한 장 = 실제 픽)과 모양이 달라 픽으로 읽히지 않는다.
    const top3 = preferences.slice(0, 3);
    return (
      <div
        className={`flex items-center gap-6 overflow-hidden rounded-xl bg-black/35 ${
          left ? "pl-6" : "flex-row-reverse pr-6"
        } ${bigPref === "icons" ? (left ? "pr-5" : "pl-5") : ""}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={member.avatar || "/images/placeholders/non-avatar-64.png"}
          alt=""
          className="h-20 w-20 shrink-0 rounded-full object-cover"
          style={{ boxShadow: `0 0 0 2px ${color}99` }}
        />
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[34px] font-black leading-tight text-white ${
              left ? "" : "text-right"
            }`}
          >
            <PlayerName player={member} fallback="미정" />
          </p>
          <div
            className={`mt-1 flex items-center gap-2 ${
              left ? "" : "flex-row-reverse"
            }`}
          >
            {tier.icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={tier.icon} alt="" className="h-8 w-8 object-contain" />
            )}
            <span
              className="whitespace-nowrap text-xl font-black"
              style={{ color: tier.color }}
            >
              {tier.text}
            </span>
          </div>
        </div>
        {top3.length > 0 && (
          <div
            className={`flex h-full shrink-0 items-center gap-3 ${
              left ? "" : "flex-row-reverse"
            }`}
          >
            <span
              className={`whitespace-nowrap text-sm font-black leading-tight text-white/45 ${
                left ? "text-right" : "text-left"
              }`}
            >
              선호
              <br />
              챔피언
            </span>
            {bigPref === "icons" ? (
              <span className={`flex gap-2 ${left ? "" : "flex-row-reverse"}`}>
                {top3.map((preference: any, index: number) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={`${preference.championId}-${index}`}
                    src={getChampionIconUrl(preference.championId)}
                    alt=""
                    className="h-[84px] w-[84px] rounded-lg object-cover"
                  />
                ))}
              </span>
            ) : (
              // 줄 높이를 꽉 채우는 세로 조각 세 장
              <span
                className={`flex h-full gap-[3px] ${left ? "" : "flex-row-reverse"}`}
              >
                {top3.map((preference: any, index: number) => {
                  const url = introArtUrl(preference.championId);
                  return url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={`${preference.championId}-${index}`}
                      src={url}
                      alt=""
                      className="h-full w-[112px] object-cover"
                      style={{ objectPosition: "center 18%" }}
                    />
                  ) : null;
                })}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  if (lean && plain) {
    // 그림 없는 구성 — 바깥쪽에 아바타 · 이름, 가운데 쪽에 티어. 두 선수의 티어가 라인 칸을 사이에 두고 마주 본다.
    // 큰 챔피언 그림은 실제 픽으로 오해할 수 있어 뺐다(운영자 지적 2026-12-28).
    return (
      <div
        className={`flex items-center gap-6 rounded-xl bg-black/35 px-6 ${
          left ? "" : "flex-row-reverse"
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={member.avatar || "/images/placeholders/non-avatar-64.png"}
          alt=""
          className="h-20 w-20 shrink-0 rounded-full object-cover"
          style={{ boxShadow: `0 0 0 2px ${color}99` }}
        />
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[36px] font-black leading-tight text-white ${
              left ? "" : "text-right"
            }`}
          >
            <PlayerName player={member} fallback="미정" />
          </p>
          {prefIcons && preferences.length > 0 && (
            <div
              className={`mt-1.5 flex items-center gap-2 ${
                left ? "" : "flex-row-reverse"
              }`}
            >
              <span className="whitespace-nowrap text-sm font-black text-white/45">
                선호
              </span>
              <span
                className={`flex shrink-0 gap-1 ${left ? "" : "flex-row-reverse"}`}
              >
                {preferences
                  .slice(0, 3)
                  .map((preference: any, index: number) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={`${preference.championId}-${index}`}
                      src={getChampionIconUrl(preference.championId)}
                      alt=""
                      className="h-7 w-7 rounded object-cover"
                    />
                  ))}
              </span>
            </div>
          )}
        </div>
        <div
          className={`flex shrink-0 items-center gap-3 ${
            left ? "" : "flex-row-reverse"
          }`}
        >
          <span
            className="whitespace-nowrap text-2xl font-black"
            style={{ color: tier.color }}
          >
            {tier.text}
          </span>
          {tier.icon && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={tier.icon} alt="" className="h-14 w-14 object-contain" />
          )}
        </div>
      </div>
    );
  }

  if (lean) {
    // 덜어 낸 구성 — 아바타 · 이름 · 티어만 글자로 두고, 주 챔피언은 가운데 쪽에 큰 그림으로.
    // 랭킹 · 칭찬 · 선호 챔피언 다섯 개는 뺐다(한 줄에 일곱 가지가 들어가 표처럼 빽빽했다).
    const leanArt = introArtUrl(preferences[0]?.championId);
    return (
      <div
        className={`relative flex items-center gap-6 overflow-hidden rounded-xl bg-black/35 px-6 ${
          left ? "" : "flex-row-reverse"
        }`}
      >
        {leanArt && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={leanArt}
            alt=""
            className="absolute inset-y-0 h-full w-[58%] object-cover"
            style={{
              [left ? "right" : "left"]: 0,
              objectPosition: "center 24%",
              // 레드는 좌우로 뒤집어 가운데를 보게 — 마스크도 같이 뒤집히므로 방향은 양쪽이 같다
              transform: left ? undefined : "scaleX(-1)",
              maskImage: "linear-gradient(90deg, transparent 0%, #000 60%)",
              WebkitMaskImage:
                "linear-gradient(90deg, transparent 0%, #000 60%)",
            }}
          />
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={member.avatar || "/images/placeholders/non-avatar-64.png"}
          alt=""
          className="relative h-20 w-20 shrink-0 rounded-full object-cover"
          style={{ boxShadow: `0 0 0 2px ${color}99` }}
        />
        <div className="relative min-w-0 flex-1">
          <p
            className={`truncate text-[34px] font-black leading-tight text-white ${
              left ? "" : "text-right"
            }`}
          >
            <PlayerName player={member} fallback="미정" />
          </p>
          <div
            className={`mt-1 flex items-center gap-2 ${
              left ? "" : "flex-row-reverse"
            }`}
          >
            {tier.icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={tier.icon} alt="" className="h-8 w-8 object-contain" />
            )}
            <span
              className="whitespace-nowrap text-xl font-black"
              style={{ color: tier.color }}
            >
              {tier.text}
            </span>
          </div>
        </div>
        {leanScore && member.lineScore != null && (
          <p
            className="relative shrink-0 rounded-lg bg-[rgba(9,9,15,0.72)] px-3.5 py-2 text-[30px] font-black leading-none tabular-nums"
            style={{ color: ahead ? color : "rgba(255,255,255,0.6)" }}
          >
            {Number(member.lineScore).toFixed(1)}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative flex items-center gap-5 overflow-hidden rounded-xl bg-black/35 px-5 ${
        left ? "" : "flex-row-reverse"
      }`}
    >
      {artUrl && (
        <>
          {/* 주 챔피언 그림 — 바깥쪽(아바타·이름 뒤)에 깔고 가운데 쪽으로 사라진다. 티어·점수 밑에는 깔지 않는다 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={artUrl}
            alt=""
            className="absolute inset-y-0 h-full w-[58%] object-cover"
            style={{
              [left ? "left" : "right"]: 0,
              objectPosition: "center 24%",
              // 레드는 그림을 좌우로 뒤집어 가운데를 보게
              transform: left ? undefined : "scaleX(-1)",
              // 좌우로 뒤집으면 마스크도 같이 뒤집히므로 방향은 양쪽 모두 같다
              maskImage: "linear-gradient(90deg, #000 45%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(90deg, #000 45%, transparent 100%)",
            }}
          />
          {/* 이름이 읽히게 그림을 한 톤 누른다 */}
          <div
            className="absolute inset-y-0 w-[58%]"
            style={{
              [left ? "left" : "right"]: 0,
              background: `linear-gradient(${left ? "90deg" : "270deg"}, rgba(9,9,15,0.62) 0%, rgba(9,9,15,0.5) 60%, transparent 100%)`,
            }}
          />
        </>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={member.avatar || "/images/placeholders/non-avatar-64.png"}
        alt=""
        className="relative h-[72px] w-[72px] shrink-0 rounded-full object-cover"
        style={{ boxShadow: `0 0 0 2px ${color}99` }}
      />
      <div className="relative min-w-0 flex-1">
        <div
          className={`flex min-w-0 items-center gap-2.5 ${
            left ? "" : "flex-row-reverse"
          }`}
          style={
            artUrl ? { textShadow: "0 2px 10px rgba(0,0,0,0.95)" } : undefined
          }
        >
          <p className="min-w-0 truncate text-[28px] font-black text-white">
            <PlayerName player={member} fallback="미정" />
          </p>
          {showBadge && badge.rank != null && (
            <span
              className="shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-sm font-black tabular-nums text-white"
              style={{
                background: artUrl ? "rgba(9,9,15,0.7)" : `${accent}33`,
              }}
            >
              랭킹 #{badge.rank}
            </span>
          )}
        </div>
        <div
          className={`mt-1.5 flex h-7 items-center gap-2 ${
            left ? "" : "flex-row-reverse"
          }`}
        >
          {preferences.length > 0 && (
            <span
              className={`flex shrink-0 gap-1 ${left ? "" : "flex-row-reverse"}`}
            >
              {preferences.map((preference: any, index: number) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={`${preference.championId}-${index}`}
                  src={getChampionIconUrl(preference.championId)}
                  alt=""
                  className="h-7 w-7 rounded object-cover"
                />
              ))}
            </span>
          )}
          {showBadge && badge.commendations > 0 && (
            <span
              className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-sm font-black text-white/80 ${
                artUrl ? "bg-[rgba(9,9,15,0.7)]" : "bg-white/10"
              }`}
            >
              칭찬 {badge.commendations}
              {badge.topTag ? ` · ${commendationTagLabel(badge.topTag)}` : ""}
            </span>
          )}
        </div>
      </div>
      <div
        className={`relative flex w-[168px] shrink-0 items-center gap-2 ${
          left ? "justify-end" : "flex-row-reverse justify-end"
        }`}
        style={artUrl ? { textShadow: "0 2px 8px rgba(0,0,0,0.9)" } : undefined}
      >
        {tier.icon && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={tier.icon} alt="" className="h-9 w-9 object-contain" />
        )}
        <span
          className="whitespace-nowrap text-lg font-black"
          style={{ color: tier.color }}
        >
          {tier.text}
        </span>
      </div>
      {duel ? (
        // 점수 대결 — 높은 쪽은 팀 색, 낮은 쪽은 흐리게. 막대는 가운데(라인 칸) 쪽으로 자란다
        <div
          className="relative w-[150px] shrink-0"
          style={
            artUrl ? { textShadow: "0 2px 8px rgba(0,0,0,0.9)" } : undefined
          }
        >
          <p
            className={`text-[32px] font-black leading-none tabular-nums ${left ? "text-right" : "text-left"}`}
            style={{ color: ahead ? color : "rgba(255,255,255,0.5)" }}
          >
            {member.lineScore != null
              ? Number(member.lineScore).toFixed(1)
              : "—"}
          </p>
          <div
            className={`mt-2 flex h-2 overflow-hidden rounded-full bg-white/10 ${left ? "justify-end" : "justify-start"}`}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${scorePct}%`,
                background: ahead ? color : "rgba(255,255,255,0.35)",
              }}
            />
          </div>
        </div>
      ) : (
        <div
          className="relative w-[104px] shrink-0 text-center"
          style={
            artUrl ? { textShadow: "0 2px 8px rgba(0,0,0,0.9)" } : undefined
          }
        >
          <p className="text-[28px] font-black leading-none tabular-nums text-white">
            {member.lineScore != null
              ? Number(member.lineScore).toFixed(1)
              : "—"}
          </p>
          <p className="mt-1.5 whitespace-nowrap text-sm font-black text-white/45">
            라인 점수
          </p>
        </div>
      )}
    </div>
  );
}

/** 경기 소개의 팀 머리 — 결과 화면 TeamHead 와 같은 자리·크기. 승패 배지 자리에 팀 점수가 온다 */
function IntroTeamHead({
  team,
  color,
  align,
  showScore = true,
}: {
  team: any;
  color: string;
  align: "left" | "right";
  showScore?: boolean;
}) {
  return (
    <div
      className={`flex min-w-0 items-center gap-4 ${
        align === "right" ? "flex-row-reverse text-right" : "text-left"
      }`}
    >
      <p
        className="min-w-0 truncate text-[52px] font-black leading-none"
        style={{ color }}
      >
        <TeamName team={team} fallback="팀 미정" />
      </p>
      {showScore && team?.balanceTotal != null && (
        <span className="shrink-0 whitespace-nowrap rounded-md bg-white/[0.08] px-3 py-1 text-xl font-black tabular-nums text-white/70">
          팀 점수 {Number(team.balanceTotal).toFixed(1)}
        </span>
      )}
    </div>
  );
}

/** 그 라인에서 고른 선호 챔피언 — 고른 순서대로 최대 n 개 */
function introPreferences(member: any, role: string, n: number) {
  return (member?.championPreferences ?? [])
    .filter((item: any) => normalizeRole(item.role) === role)
    .sort((a: any, b: any) => Number(a.order ?? 0) - Number(b.order ?? 0))
    .slice(0, n);
}

/**
 * 경기 소개의 로비 카드 한 칸(px). 높이 258 = 카드 252 + 카드 테두리 상품의 바깥 틀 3px×2 —
 * 테두리가 없는 카드는 칸 안쪽으로 3px 들여 그려 테두리를 단 카드와 그림 크기를 맞춘다(대기실과 같은 방식).
 * 로비 카드는 폭에 맞춰 늘어나므로 가로는 화면 폭에 맞춰 잡았다.
 */
const INTRO_LOBBY_CELL = { w: 266, h: 258, gap: 10 };
/** 다섯 장 한 줄(1370px)을 이 배율로 키운다 — 1671px. 두 줄 + 팀 이름 두 줄이 무대 높이에 맞는 값 */
const INTRO_LOBBY_SCALE = 1.22;

/**
 * 경기 소개의 선수를 로비 카드가 읽는 모양으로 바꾼다(대기실의 toWaitingCardParticipant 와 같은 일).
 * 라인은 줄 사이 라벨이 알려 주므로 카드에는 넣지 않고, 티어만 적는다.
 */
function toIntroCardParticipant(member: any, displayName: string) {
  return {
    id: member.userId,
    userId: member.userId,
    username: displayName,
    avatar: member.avatar ?? null,
    isReady: true,
    isHost: false,
    riotAccount: {
      gameName: displayName,
      tier: member.tier ?? null,
      rank: member.rank ?? null,
      mainRole: null,
      subRole: null,
      roleTiers: [],
      hostAdjustedRoles: [],
    },
  };
}

/** 시안 c — 로비 카드 다섯 장 한 줄. 카드 아래쪽(준비 띠 자리)에 선호 챔피언 세 개 */
function IntroLobbyRow({
  roster,
  color,
  nameDisplay,
}: {
  roster: { role: string; member?: any }[];
  color: string;
  nameDisplay: any;
}) {
  const cell = INTRO_LOBBY_CELL;
  const width = cell.w * 5 + cell.gap * 4;
  return (
    // 팀 색을 옅게 깐 띠 — 색 막대 대신 바탕색으로 팀을 가른다
    <div
      className="mx-auto rounded-2xl p-3"
      style={{
        width: width * INTRO_LOBBY_SCALE + 24,
        background: `color-mix(in srgb, ${color} 13%, transparent)`,
      }}
    >
      <div
        style={{
          width: width * INTRO_LOBBY_SCALE,
          height: cell.h * INTRO_LOBBY_SCALE,
        }}
      >
        {/* dark — 로비 카드는 사이트 테마 변수를 쓴다. 방송 화면은 늘 어두운 카드로 고정한다 */}
        <div
          className="dark flex"
          style={{
            width,
            height: cell.h,
            gap: cell.gap,
            transform: `scale(${INTRO_LOBBY_SCALE})`,
            transformOrigin: "top left",
          }}
        >
          {roster.map(({ role, member }) => {
            if (!member) {
              return (
                <div
                  key={role}
                  className="flex items-center justify-center"
                  style={{ width: cell.w, height: cell.h }}
                >
                  <div style={{ width: cell.w - 6 }}>
                    <EmptyPortraitSlot size="lg" index={0} />
                  </div>
                </div>
              );
            }
            const cosmetics = member.cosmetics ?? null;
            const preferences = introPreferences(member, role, 3);
            const framed = Boolean(findCosmetic(cosmetics?.CARD_FRAME));
            return (
              <div
                key={role}
                className="flex items-center justify-center"
                style={{ width: cell.w, height: cell.h }}
              >
                <div style={{ width: framed ? cell.w : cell.w - 6 }}>
                  <PortraitParticipantCard
                    {...WAITING_CARD_PROPS}
                    p={toIntroCardParticipant(
                      member,
                      playerDisplayName(member, nameDisplay) || "선수",
                    )}
                    size="lg"
                    frameCode={cosmetics?.CARD_FRAME ?? null}
                    avatarFrameCode={cosmetics?.AVATAR_FRAME ?? null}
                    nameStyleCode={cosmetics?.NAME_STYLE ?? null}
                    nameTint={cosmetics?.nameTint ?? null}
                    footer={
                      preferences.length > 0 ? (
                        <div className="rounded-md bg-black/40 px-2 pb-2 pt-1.5 text-center">
                          <p className="whitespace-nowrap text-[10px] font-bold text-white/60">
                            선호 챔피언
                          </p>
                          <div className="mt-1 flex justify-center gap-1.5">
                            {preferences.map(
                              (preference: any, index: number) => (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  key={`${preference.championId}-${index}`}
                                  src={getChampionIconUrl(
                                    preference.championId,
                                  )}
                                  alt=""
                                  className="h-14 w-14 rounded-md object-cover"
                                />
                              ),
                            )}
                          </div>
                        </div>
                      ) : (
                        <span />
                      )
                    }
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** 챔피언 세로 그림(롤 로딩 화면에 쓰이는 그림, 308×560) 주소 */
function introLoadingArtUrl(championId: unknown) {
  const raw = String(championId ?? "").trim();
  if (!raw) return null;
  const key = /^\d+$/.test(raw) ? CHAMPION_ID_TO_KEY[Number(raw)] : raw;
  return key
    ? `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${key}_0.jpg`
    : null;
}

/** 로딩 화면풍 카드 크기(px) */
const INTRO_LOADING_CARD = { w: 252, h: 384, art: 232, gap: 34 };

/**
 * 시안 d · e — 롤 로딩 화면의 선수 카드를 본뜬 세로 카드.
 * 위쪽 큰 그림 · 가운데 이름과 티어 · 아래쪽 선호 챔피언(로딩 화면에서 주문 · 룬이 놓이는 자리).
 * 큰 그림은 d 에서는 프로필 사진, e 에서는 선호 1순위 챔피언(「선호 1순위」 딱지를 붙여 픽과 구별한다).
 */
function IntroLoadingCard({
  member,
  role,
  color,
  art,
}: {
  member?: any;
  role: string;
  color: string;
  art: "avatar" | "champion" | "profile";
}) {
  const size = INTRO_LOADING_CARD;
  // 관리자가 추가한 꾸미기 상품의 그림 정의가 들어오면 다시 그린다
  useCosmeticCatalog();
  const { settings } = useBroadcastLook();
  const cosmetics = member?.cosmetics ?? null;
  // 프로필 구성에서 쓰는 꾸미기 — 프로필 배경 · 카드 장식 · 아바타 장식
  const bannerFx = findCosmetic(cosmetics?.PROFILE_BANNER)?.liveBanner;
  const cardFrame = findCosmetic(cosmetics?.CARD_FRAME);
  const avatarFx = findCosmetic(cosmetics?.AVATAR_FRAME)?.avatarEffect;
  const roleIcon = getRoleIcon(role);
  const tier = member ? tierBadge(member.tier, member.rank) : null;
  const preferences = introPreferences(member, role, 3);
  const championArt =
    art === "champion" ? introLoadingArtUrl(preferences[0]?.championId) : null;
  // 큰 그림에 쓴 챔피언은 아래 줄에서 뺀다(같은 얼굴이 두 번 나오지 않게)
  const strip = championArt ? preferences.slice(1) : preferences;
  const avatar = member?.avatar || "/images/placeholders/non-avatar-256.png";
  return (
    <div
      className="relative flex shrink-0 flex-col overflow-hidden rounded-xl bg-[#0c0e15]"
      style={{
        width: size.w,
        height: size.h,
        // 카드 둘레 전체에 팀 색 가는 선(한쪽만 긋는 색 막대가 아니다)
        boxShadow: `0 0 0 2px color-mix(in srgb, ${color} 60%, transparent), 0 18px 40px rgba(0,0,0,.45)`,
      }}
    >
      {/* 큰 그림 */}
      <div
        className="relative isolate shrink-0 overflow-hidden"
        style={{ height: size.art }}
      >
        {art === "profile" ? (
          <>
            {/* 바탕 — 프로필 배경 상품 > 카드 장식 상품 > 프로필 사진을 크게 흐린 것 순으로 */}
            {bannerFx ? (
              <LiveBanner code={bannerFx} />
            ) : cardFrame?.cardVideo || cardFrame?.effect ? (
              <div className="absolute inset-0">
                {cardFrame.cardVideo && (
                  <LiveBanner code={cardFrame.cardVideo} />
                )}
                {cardFrame.effect && (
                  <CosmeticEffect code={cardFrame.effect} px={3} />
                )}
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatar}
                alt=""
                className="absolute inset-0 h-full w-full scale-150 object-cover opacity-70 blur-2xl saturate-150"
              />
            )}
            {/* 가운데 둥근 프로필 사진 — 사이트 프로필과 같은 모양(아바타 장식 포함) */}
            <div className="absolute inset-0 flex items-center justify-center pt-5">
              <AvatarDecoration code={avatarFx} size={132}>
                <div
                  className="relative h-[132px] w-[132px] overflow-hidden rounded-full bg-[#0c0e15]"
                  style={{
                    boxShadow: "0 0 0 4px #0c0e15, 0 10px 28px rgba(0,0,0,.55)",
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={avatar}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                </div>
              </AvatarDecoration>
            </div>
          </>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={championArt ?? avatar}
            alt=""
            className={`h-full w-full object-cover ${championArt ? "object-top" : ""}`}
          />
        )}
        {/* 아래로 갈수록 카드 바탕색으로 — 이름 칸과 이어지게 */}
        <div className="absolute inset-0 -z-0 bg-[linear-gradient(180deg,rgba(12,14,21,0)_52%,rgba(12,14,21,.92)_100%)]" />
        {/* 왼쪽 위: 라인 */}
        <span className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded-md bg-black/65 px-2 py-1">
          {roleIcon && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={roleIcon}
              alt=""
              className="h-5 w-5 brightness-0 invert"
            />
          )}
          <span className="whitespace-nowrap text-sm font-black text-white/85">
            {LANE_KO[role] ?? ""}
          </span>
        </span>
        {championArt && (
          <span className="absolute right-2.5 top-2.5 whitespace-nowrap rounded-md bg-black/65 px-2 py-1 text-sm font-black text-amber-200">
            선호 1순위
          </span>
        )}
      </div>
      {/* 이름 · 티어 */}
      <div className="px-3 pt-1 text-center">
        <p className="truncate text-[26px] font-black leading-tight text-white">
          {art === "profile" ? (
            // 장착한 닉네임 글꼴로
            <UserName
              styleCode={cosmetics?.NAME_STYLE ?? null}
              tint={cosmetics?.nameTint ?? null}
            >
              {playerDisplayName(member, settings.nameDisplay) || "미정"}
            </UserName>
          ) : (
            <PlayerName player={member} fallback="미정" />
          )}
        </p>
        {tier && (
          <div className="mt-1 flex items-center justify-center gap-1.5">
            {tier.icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={tier.icon} alt="" className="h-7 w-7 object-contain" />
            )}
            <span
              className="whitespace-nowrap text-[17px] font-black"
              style={{ color: tier.color }}
            >
              {tier.text}
            </span>
          </div>
        )}
      </div>
      {/* 선호 챔피언 — 로딩 화면의 주문 · 룬 자리 */}
      {strip.length > 0 && (
        <div className="mt-auto flex items-center justify-center gap-2 bg-black/35 py-2.5">
          <span className="whitespace-nowrap text-[13px] font-black text-white/45">
            선호
          </span>
          {strip.map((preference: any, index: number) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={`${preference.championId}-${index}`}
              src={getChampionIconUrl(preference.championId)}
              alt=""
              className="h-11 w-11 rounded-md object-cover"
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** 시안 g 카드 크기(px) — 위쪽 가는 선을 빼고 무대를 위아래로 꽉 쓴다 */
const INTRO_BOLD_CARD = { w: 304, h: 400, gap: 18 };
/** 오른쪽 위 · 왼쪽 아래 모서리를 비스듬히 자른 모양 */
const INTRO_BOLD_CUT =
  "polygon(0 0, calc(100% - 30px) 0, 100% 30px, 100% 100%, 30px 100%, 0 calc(100% - 30px))";

/**
 * 시안 g — f(세로 카드 + 사이트 프로필)를 더 과감하게.
 * - 프로필 바탕(프로필 배경 > 카드 장식 > 흐린 프로필 사진)을 카드 전체에 깔고
 * - 라인 아이콘을 카드 뒤에 크게 비치게 하고
 * - 모서리를 자른 카드 둘레에 팀 색이 한쪽에서 번지는 테두리를 두른다.
 */
function IntroBoldCard({
  member,
  role,
  color,
  index,
  teamTint = false,
}: {
  member?: any;
  role: string;
  color: string;
  index: number;
  /** 카드 바탕을 팀 색으로(시안 i) — 꺼져 있으면 프로필 사진을 흐려 깐 색(시안 g) */
  teamTint?: boolean;
}) {
  const size = INTRO_BOLD_CARD;
  // 관리자가 추가한 꾸미기 상품의 그림 정의가 들어오면 다시 그린다
  useCosmeticCatalog();
  const { settings } = useBroadcastLook();
  const cosmetics = member?.cosmetics ?? null;
  const bannerFx = findCosmetic(cosmetics?.PROFILE_BANNER)?.liveBanner;
  const cardFrame = findCosmetic(cosmetics?.CARD_FRAME);
  const avatarFx = findCosmetic(cosmetics?.AVATAR_FRAME)?.avatarEffect;
  const roleIcon = getRoleIcon(role);
  const tier = member ? tierBadge(member.tier, member.rank) : null;
  const preferences = introPreferences(member, role, 3);
  const avatar = member?.avatar || "/images/placeholders/non-avatar-256.png";
  const displayName = playerDisplayName(member, settings.nameDisplay) || "미정";
  return (
    // 바깥 — 팀 색이 왼쪽 위에서 번져 나가는 2px 테두리(카드와 같은 모양으로 잘라 낸 바탕)
    <div
      className="shrink-0 p-[2px]"
      style={{
        width: size.w,
        height: size.h,
        clipPath: INTRO_BOLD_CUT,
        background: teamTint
          ? // 둘레 전체가 팀 색
            `color-mix(in srgb, ${color} 85%, #0b0d14)`
          : `linear-gradient(150deg, ${color} 0%, color-mix(in srgb, ${color} 35%, transparent) 42%, rgba(255,255,255,.10) 100%)`,
        animation: `nexus-result-rise 620ms cubic-bezier(.2,.8,.2,1) ${180 + index * 90}ms both`,
      }}
    >
      <div
        className="relative isolate h-full w-full overflow-hidden bg-[#0b0d14]"
        style={{ clipPath: INTRO_BOLD_CUT }}
      >
        {/* 바탕 — 카드 전체에 */}
        {bannerFx ? (
          <LiveBanner code={bannerFx} />
        ) : cardFrame?.cardVideo || cardFrame?.effect ? (
          <div className="absolute inset-0">
            {cardFrame.cardVideo && <LiveBanner code={cardFrame.cardVideo} />}
            {cardFrame.effect && (
              <CosmeticEffect code={cardFrame.effect} px={3} />
            )}
          </div>
        ) : teamTint ? (
          // 팀 색 바탕 — 위에서 진하고 아래로 갈수록 카드 바탕색으로
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(180deg, color-mix(in srgb, ${color} 62%, #0b0d14) 0%, color-mix(in srgb, ${color} 30%, #0b0d14) 46%, color-mix(in srgb, ${color} 12%, #0b0d14) 100%)`,
            }}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatar}
            alt=""
            className="absolute inset-0 h-full w-full scale-150 object-cover opacity-80 blur-2xl saturate-150"
          />
        )}
        {/* 아래로 갈수록 어둡게 — 이름과 선호 챔피언이 읽히게(팀 색 바탕은 이미 아래가 어두워 생략) */}
        {!(teamTint && !bannerFx && !cardFrame) && (
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(11,13,20,.10)_0%,rgba(11,13,20,.30)_42%,rgba(11,13,20,.93)_74%,rgba(11,13,20,.98)_100%)]" />
        )}
        {/* 라인 아이콘을 카드 뒤에 크게 */}
        {roleIcon && !teamTint && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={roleIcon}
            alt=""
            className="absolute -right-10 -top-8 h-[250px] w-[250px] rotate-12 opacity-[0.10] brightness-0 invert"
          />
        )}
        {/* 왼쪽 위: 라인 — 글자 없이 아이콘만 */}
        {roleIcon && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={roleIcon}
            alt={LANE_KO[role] ?? ""}
            className="absolute left-3.5 top-3.5 z-10 h-10 w-10 brightness-0 drop-shadow-[0_1px_4px_rgba(0,0,0,.9)] invert"
          />
        )}
        {/* 둥근 프로필 사진(아바타 장식 포함) */}
        <div className="absolute inset-x-0 top-[62px] flex justify-center">
          <AvatarDecoration code={avatarFx} size={146}>
            <div
              className="relative h-[146px] w-[146px] overflow-hidden rounded-full bg-[#0b0d14]"
              style={{
                boxShadow: `0 0 0 4px #0b0d14, 0 0 0 6px color-mix(in srgb, ${color} 70%, transparent), 0 14px 34px rgba(0,0,0,.6)`,
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={avatar} alt="" className="h-full w-full object-cover" />
            </div>
          </AvatarDecoration>
        </div>
        {/* 아래쪽 — 이름 · 티어 · 선호 챔피언 */}
        <div className="absolute inset-x-0 bottom-0 px-4 pb-4 text-center">
          {/* 긴 닉네임은 글자를 줄여 한 줄에 담는다(그래도 넘치면 말줄임) */}
          <p
            className="truncate font-black leading-tight text-white drop-shadow-[0_2px_6px_rgba(0,0,0,.9)]"
            style={{
              fontSize:
                displayName.length > 11 ? 22 : displayName.length > 8 ? 26 : 32,
              lineHeight: "40px",
            }}
          >
            <UserName
              styleCode={cosmetics?.NAME_STYLE ?? null}
              tint={cosmetics?.nameTint ?? null}
            >
              {displayName}
            </UserName>
          </p>
          {tier && (
            <div className="mt-0.5 flex items-center justify-center gap-1.5">
              {tier.icon && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={tier.icon}
                  alt=""
                  className="h-8 w-8 object-contain"
                />
              )}
              <span
                className="whitespace-nowrap text-lg font-black"
                style={{ color: tier.color }}
              >
                {tier.text}
              </span>
            </div>
          )}
          {preferences.length > 0 && (
            <div className="mt-2.5 flex items-end justify-center gap-2.5">
              <span className="whitespace-nowrap pb-1 text-left text-[13px] font-black leading-tight text-white/50">
                선호
                <br />
                챔피언
              </span>
              {preferences.map((preference: any, order: number) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={`${preference.championId}-${order}`}
                  src={getChampionIconUrl(preference.championId)}
                  alt=""
                  // 1순위만 조금 크게
                  className={`rounded-lg object-cover ${order === 0 ? "h-[66px] w-[66px]" : "h-[54px] w-[54px]"}`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 시안 h — 미니멀. 팀마다 팀 색을 옅게 깐 판 하나에 담아, 어느 줄이 어느 팀인지 판 색과 머리줄로 바로 읽히게 한다.
 * 카드는 무늬 · 빛 · 잘린 모서리 없이 평평하게 — 라인 · 둥근 프로필 사진 · 이름 · 티어 · 선호 챔피언만.
 */
function IntroMinimalCard({
  member,
  role,
  color,
}: {
  member?: any;
  role: string;
  color: string;
}) {
  // 관리자가 추가한 꾸미기 상품의 그림 정의가 들어오면 다시 그린다
  useCosmeticCatalog();
  const { settings } = useBroadcastLook();
  const cosmetics = member?.cosmetics ?? null;
  const avatarFx = findCosmetic(cosmetics?.AVATAR_FRAME)?.avatarEffect;
  const roleIcon = getRoleIcon(role);
  const tier = member ? tierBadge(member.tier, member.rank) : null;
  const preferences = introPreferences(member, role, 3);
  const avatar = member?.avatar || "/images/placeholders/non-avatar-256.png";
  return (
    <div className="relative flex h-[304px] min-w-0 flex-1 flex-col items-center rounded-2xl bg-[#0b0d13]/85 px-3 pb-4 pt-9 text-center">
      {/* 라인 — 왼쪽 위 구석(가운데 위에 두면 왕관 · 후광 같은 아바타 장식이 덮는다) */}
      <div className="absolute left-3.5 top-3 flex items-center gap-1.5">
        {roleIcon && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={roleIcon}
            alt=""
            className="h-5 w-5 opacity-60 brightness-0 invert"
          />
        )}
        <span className="whitespace-nowrap text-[15px] font-black text-white/50">
          {LANE_KO[role] ?? ""}
        </span>
      </div>
      {/* 둥근 프로필 사진 — 둘레는 팀 색 */}
      <div>
        <AvatarDecoration code={avatarFx} size={100}>
          <div
            className="h-[100px] w-[100px] overflow-hidden rounded-full"
            style={{ boxShadow: `0 0 0 3px ${color}` }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={avatar} alt="" className="h-full w-full object-cover" />
          </div>
        </AvatarDecoration>
      </div>
      <p className="mt-3 w-full truncate text-[28px] font-black leading-tight text-white">
        <UserName
          styleCode={cosmetics?.NAME_STYLE ?? null}
          tint={cosmetics?.nameTint ?? null}
        >
          {playerDisplayName(member, settings.nameDisplay) || "미정"}
        </UserName>
      </p>
      {tier && (
        <span
          className="whitespace-nowrap text-[17px] font-black"
          style={{ color: tier.color }}
        >
          {tier.text}
        </span>
      )}
      {preferences.length > 0 && (
        <div className="mt-auto flex items-center justify-center gap-2">
          <span className="whitespace-nowrap text-[13px] font-black text-white/40">
            선호
          </span>
          {preferences.map((preference: any, order: number) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={`${preference.championId}-${order}`}
              src={getChampionIconUrl(preference.championId)}
              alt=""
              className="h-[52px] w-[52px] rounded-lg object-cover"
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** 시안 h — 한 팀의 판. 머리줄(진영 딱지 + 팀 이름) 아래 카드 다섯 장 */
function IntroMinimalTeam({
  team,
  roster,
  color,
  side,
}: {
  team: any;
  roster: { role: string; member?: any }[];
  color: string;
  side: "BLUE" | "RED";
}) {
  return (
    <div
      className="rounded-3xl px-4 pb-4 pt-3"
      style={{
        // 팀 색을 옅게 깐 판 — 색 막대 없이 바탕색으로 팀을 가른다
        background: `color-mix(in srgb, ${color} 20%, rgba(10,12,18,.55))`,
      }}
    >
      <div className="flex h-[52px] items-center gap-3 px-1">
        <span
          className="whitespace-nowrap rounded-md px-2.5 py-1 text-[15px] font-black tracking-[0.12em] text-white"
          style={{ background: color }}
        >
          {side}
        </span>
        <p className="min-w-0 truncate text-[38px] font-black leading-[1.2] text-white">
          <TeamName team={team} fallback="팀 미정" />
        </p>
      </div>
      <div className="mt-2 flex gap-3">
        {roster.map(({ role, member }) => (
          <IntroMinimalCard
            key={role}
            member={member}
            role={role}
            color={color}
          />
        ))}
      </div>
    </div>
  );
}

/** 시안 a — 가로 카드. 위쪽에 아바타 · 이름 · 티어, 아래쪽에 선호 챔피언 세 개를 크게 */
function IntroRowCard({
  member,
  role,
  color,
}: {
  member?: any;
  role: string;
  color: string;
}) {
  if (!member) {
    return (
      <div className="flex h-[236px] items-center justify-center rounded-2xl bg-black/20 text-2xl font-black text-white/30">
        미정
      </div>
    );
  }
  const tier = tierBadge(member.tier, member.rank);
  const preferences = introPreferences(member, role, 3);
  return (
    <div className="flex h-[236px] flex-col justify-between rounded-2xl bg-black/40 p-5">
      <div className="flex min-w-0 items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={member.avatar || "/images/placeholders/non-avatar-64.png"}
          alt=""
          className="h-[84px] w-[84px] shrink-0 rounded-full object-cover"
          style={{ boxShadow: `0 0 0 3px ${color}` }}
        />
        <div className="min-w-0">
          <p className="truncate text-[30px] font-black leading-tight text-white">
            <PlayerName player={member} fallback="미정" />
          </p>
          <div className="mt-1 flex items-center gap-2">
            {tier.icon && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={tier.icon} alt="" className="h-8 w-8 object-contain" />
            )}
            <span
              className="whitespace-nowrap text-xl font-black"
              style={{ color: tier.color }}
            >
              {tier.text}
            </span>
          </div>
        </div>
      </div>
      {preferences.length > 0 && (
        <div className="flex items-end justify-between gap-3">
          <span className="whitespace-nowrap pb-1 text-sm font-black leading-tight text-white/45">
            선호
            <br />
            챔피언
          </span>
          <span className="flex gap-2">
            {preferences.map((preference: any, index: number) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${preference.championId}-${index}`}
                src={getChampionIconUrl(preference.championId)}
                alt=""
                className="h-[76px] w-[76px] rounded-lg object-cover"
              />
            ))}
          </span>
        </div>
      )}
    </div>
  );
}

/** 시안 b — 세로 카드. 위에서부터 라인 · 아바타 · 이름 · 티어 · 선호 챔피언 세 개(세로) */
function IntroTallCard({
  member,
  role,
  color,
}: {
  member?: any;
  role: string;
  color: string;
}) {
  const roleIcon = getRoleIcon(role);
  const tier = member ? tierBadge(member.tier, member.rank) : null;
  const preferences = introPreferences(member, role, 3);
  return (
    <div className="flex h-[572px] min-w-0 flex-1 flex-col items-center rounded-2xl bg-black/40 px-3 py-5 text-center">
      <div className="flex items-center gap-1.5">
        {roleIcon && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={roleIcon}
            alt=""
            className="h-6 w-6 brightness-0 invert opacity-80"
          />
        )}
        <span className="text-base font-black text-white/55">
          {LANE_KO[role] ?? ""}
        </span>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={member?.avatar || "/images/placeholders/non-avatar-64.png"}
        alt=""
        className="mt-4 h-[104px] w-[104px] shrink-0 rounded-full object-cover"
        style={{ boxShadow: `0 0 0 3px ${color}` }}
      />
      {/* 이름은 두 줄까지 — 카드가 좁아 한 줄로는 긴 닉네임이 잘린다 */}
      <p className="mt-4 line-clamp-2 flex h-[60px] w-full items-center justify-center break-all text-[24px] font-black leading-[1.2] text-white">
        <PlayerName player={member} fallback="미정" />
      </p>
      {tier && (
        <div className="mt-2 flex items-center gap-1.5">
          {tier.icon && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={tier.icon} alt="" className="h-8 w-8 object-contain" />
          )}
          <span
            className="whitespace-nowrap text-lg font-black"
            style={{ color: tier.color }}
          >
            {tier.text}
          </span>
        </div>
      )}
      {preferences.length > 0 && (
        <div className="mt-auto flex flex-col items-center gap-1.5">
          <span className="whitespace-nowrap text-sm font-black text-white/45">
            선호 챔피언
          </span>
          {preferences.map((preference: any, index: number) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={`${preference.championId}-${index}`}
              src={getChampionIconUrl(preference.championId)}
              alt=""
              className="h-[60px] w-[60px] rounded-lg object-cover"
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 경기 소개 — 경기 결과 스코어보드와 같은 틀로 맞췄다(운영자 요청 2026-12-28).
 * 머리는 가운데 정렬(방 제목 · 라운드), 그 아래 두 팀 이름이 VS 를 사이에 두고 마주 보고,
 * 선수는 라인별로 한 줄씩 마주 본다(탑 vs 탑 …). 예전엔 왼쪽 위 큰 영어 제목 + 팀별 판 두 장이라
 * 결과 화면과 따로 놀았고, 판 바깥쪽에 팀 색 띠가 붙어 있었다.
 */
/**
 * TEMPVAR — 시안을 실제 선수로 찍어 볼 때만 쓴다. 주소에 real 이 있으면 브라우저 저장소(nexus-intro-real)에
 * 넣어 둔 경기 정보로 방 이름과 양 팀을 바꿔 그린다. 실제 선수 정보는 저장소에 두지 않으려고 이렇게 받는다.
 */
function useIntroRealOverride(snapshot: any) {
  return useMemo(() => {
    if (typeof window === "undefined") return snapshot;
    if (!new URLSearchParams(window.location.search).has("real"))
      return snapshot;
    try {
      const raw = window.localStorage.getItem("nexus-intro-real");
      if (!raw) return snapshot;
      const real = JSON.parse(raw);
      return {
        ...snapshot,
        room: { ...snapshot?.room, name: real.roomName },
        match: { ...snapshot?.match, ...real.match },
      };
    } catch {
      return snapshot;
    }
  }, [snapshot]);
}

export function MatchIntroScene({ snapshot: given }: { snapshot: any }) {
  const snapshot = useIntroRealOverride(given);
  const look = useBroadcastLook();
  const variant = useIntroVariant();
  const match = snapshot?.match;
  const accent = accentOf(snapshot);
  if (!match) return <MatchScene snapshot={snapshot} />;

  const roundLabel =
    match.bracketRound ||
    (match.round != null ? `${match.round}라운드` : "경기");
  const roomName: string | null = snapshot?.room?.name ?? null;
  const blue = sideColor(look, "blue", match.blue?.color);
  const red = sideColor(look, "red", match.red?.color);
  const blueRoster = introRosterOf(match.blue);
  const redRoster = introRosterOf(match.red);
  // 다전제면 지금까지의 세트 스코어를 VS 아래에 보여 준다(단판은 null)
  const series = seriesScore(match);
  // 점수 막대 — 열 명의 점수 범위 안에서 35~100% 로 편다(점수 차가 작아 0 기준이면 다 똑같아 보인다)
  const allScores = [...blueRoster, ...redRoster]
    .map((slot) => slot.member?.lineScore)
    .filter((value): value is number => typeof value === "number");
  const minScore = Math.min(...allScores);
  const maxScore = Math.max(...allScores);
  const scorePctOf = (value: unknown) =>
    typeof value !== "number"
      ? 0
      : maxScore > minScore
        ? 35 + (65 * (value - minScore)) / (maxScore - minScore)
        : 100;

  // 머리(방 제목 · 라운드) — 새 구성 둘이 같이 쓴다
  const head = (
    <div className="text-center">
      {roomName && (
        <p className="truncate text-[28px] font-black text-white/80">
          {roomName}
        </p>
      )}
      <p className="mt-1 pl-[0.3em] text-xl font-black tracking-[0.3em] text-white/45">
        {roundLine(match, roundLabel)}
      </p>
    </div>
  );

  if (variant.layout === "rows") {
    // 시안 a — 위 줄 블루 다섯 장, 아래 줄 레드 다섯 장. 같은 세로줄이 같은 라인이라 위아래로 맞대결이 읽힌다
    return (
      <StageFrame accent={accent}>
        <div className="flex h-full w-full flex-col justify-center px-20 pb-32 pt-12">
          {head}
          <p
            className="mt-5 truncate text-[44px] font-black leading-none"
            style={{ color: blue }}
          >
            <TeamName team={match.blue} fallback="팀 미정" />
          </p>
          <div className="mt-3 grid grid-cols-5 gap-4">
            {blueRoster.map(({ role, member }) => (
              <IntroRowCard
                key={role}
                member={member}
                role={role}
                color={blue}
              />
            ))}
          </div>
          {/* 두 줄 사이 — 라인 이름 */}
          <div className="my-2.5 grid grid-cols-5 gap-4">
            {ROLE_ORDER.map((role) => {
              const roleIcon = getRoleIcon(role);
              return (
                <div
                  key={role}
                  className="flex items-center justify-center gap-2"
                >
                  <span className="h-px flex-1 bg-white/10" />
                  {roleIcon && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={roleIcon}
                      alt=""
                      className="h-7 w-7 brightness-0 invert opacity-80"
                    />
                  )}
                  <span className="text-lg font-black text-white/55">
                    {LANE_KO[role] ?? ""}
                  </span>
                  <span className="h-px flex-1 bg-white/10" />
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-5 gap-4">
            {redRoster.map(({ role, member }) => (
              <IntroRowCard
                key={role}
                member={member}
                role={role}
                color={red}
              />
            ))}
          </div>
          <p
            className="mt-3 truncate text-right text-[44px] font-black leading-none"
            style={{ color: red }}
          >
            <TeamName team={match.red} fallback="팀 미정" />
          </p>
        </div>
      </StageFrame>
    );
  }

  if (variant.layout === "lobby") {
    // 시안 c — a 와 같은 배치(위 블루 · 아래 레드, 같은 세로줄이 같은 라인), 카드는 대기실과 같은 로비 카드
    const rowWidth =
      (INTRO_LOBBY_CELL.w * 5 + INTRO_LOBBY_CELL.gap * 4) * INTRO_LOBBY_SCALE;
    const cellWidth = INTRO_LOBBY_CELL.w * INTRO_LOBBY_SCALE;
    return (
      <StageFrame accent={accent}>
        <div className="flex h-full w-full flex-col justify-center px-20 pb-32 pt-[108px]">
          {/* 첫 줄 — 왼쪽에 블루 팀 이름, 오른쪽에 방 제목 · 라운드 */}
          <div
            className="mx-auto flex items-end justify-between gap-8"
            style={{ width: rowWidth }}
          >
            <p
              className="min-w-0 truncate text-[40px] font-black leading-[1.2]"
              style={{ color: blue }}
            >
              <TeamName team={match.blue} fallback="팀 미정" />
            </p>
            <p className="min-w-0 truncate pb-1 text-2xl font-black text-white/55">
              {[roomName, roundLine(match, roundLabel)]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <div className="mt-2.5">
            <IntroLobbyRow
              roster={blueRoster}
              color={blue}
              nameDisplay={look.settings.nameDisplay}
            />
          </div>
          {/* 두 줄 사이 — 라인 이름(카드 한 장 폭마다 하나) */}
          <div
            className="mx-auto my-2 flex"
            style={{
              width: rowWidth,
              gap: INTRO_LOBBY_CELL.gap * INTRO_LOBBY_SCALE,
            }}
          >
            {ROLE_ORDER.map((role) => {
              const roleIcon = getRoleIcon(role);
              return (
                <div
                  key={role}
                  className="flex items-center justify-center gap-2"
                  style={{ width: cellWidth }}
                >
                  {roleIcon && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={roleIcon}
                      alt=""
                      className="h-6 w-6 brightness-0 invert opacity-80"
                    />
                  )}
                  <span className="text-lg font-black text-white/55">
                    {LANE_KO[role] ?? ""}
                  </span>
                </div>
              );
            })}
          </div>
          <IntroLobbyRow
            roster={redRoster}
            color={red}
            nameDisplay={look.settings.nameDisplay}
          />
          {/* 마지막 줄 — 오른쪽에 레드 팀 이름, 다전제면 왼쪽에 세트 스코어 */}
          <div
            className="mx-auto mt-2.5 flex items-start justify-between gap-8"
            style={{ width: rowWidth }}
          >
            <p className="min-w-0 truncate pt-1 text-2xl font-black text-white/55">
              {series
                ? `${series.bestOf}판 ${Math.ceil(series.bestOf / 2)}선승 · 세트 스코어 ${series.blue} : ${series.red}`
                : ""}
            </p>
            <p
              className="min-w-0 truncate text-[40px] font-black leading-[1.2]"
              style={{ color: red }}
            >
              <TeamName team={match.red} fallback="팀 미정" />
            </p>
          </div>
        </div>
      </StageFrame>
    );
  }

  if (variant.layout === "loading") {
    // 시안 d · e — 롤 로딩 화면처럼 위 다섯(블루) · 아래 다섯(레드). 가운데 띠에 팀 이름과 방 제목
    const size = INTRO_LOADING_CARD;
    const rowWidth = size.w * 5 + size.gap * 4;
    const art = variant.loadingArt as "avatar" | "champion" | "profile";
    return (
      <StageFrame accent={accent}>
        <div className="flex h-full w-full flex-col items-center justify-center px-20 pb-32 pt-[108px]">
          <div className="flex" style={{ gap: size.gap }}>
            {blueRoster.map(({ role, member }) => (
              <IntroLoadingCard
                key={role}
                member={member}
                role={role}
                color={blue}
                art={art}
              />
            ))}
          </div>
          {/* 가운데 띠 — 로딩 화면에서 도움말이 놓이는 자리 */}
          <div
            className="grid h-[68px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-8"
            style={{ width: rowWidth }}
          >
            <p
              className="truncate text-[34px] font-black leading-[1.2]"
              style={{ color: blue }}
            >
              <span className="mr-2 text-xl opacity-70">▲</span>
              <TeamName team={match.blue} fallback="팀 미정" />
            </p>
            <p className="max-w-[640px] truncate text-xl font-black text-white/50">
              {[
                roomName,
                roundLine(match, roundLabel),
                series ? `세트 스코어 ${series.blue} : ${series.red}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p
              className="truncate text-right text-[34px] font-black leading-[1.2]"
              style={{ color: red }}
            >
              <TeamName team={match.red} fallback="팀 미정" />
              <span className="ml-2 text-xl opacity-70">▼</span>
            </p>
          </div>
          <div className="flex" style={{ gap: size.gap }}>
            {redRoster.map(({ role, member }) => (
              <IntroLoadingCard
                key={role}
                member={member}
                role={role}
                color={red}
                art={art}
              />
            ))}
          </div>
        </div>
      </StageFrame>
    );
  }

  if (variant.layout === "bold") {
    // 시안 g — 위쪽 가는 선을 빼고 무대를 꽉 채운다. 위는 블루, 아래는 레드 빛이 깔리고 가운데 띠에서 맞붙는다
    const size = INTRO_BOLD_CARD;
    const rowWidth = size.w * 5 + size.gap * 4;
    return (
      <StageFrame accent={accent} showTopRule={false}>
        {/* 팀 색 빛 — 위 절반은 블루, 아래 절반은 레드 */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 62% 46% at 50% 24%, color-mix(in srgb, ${blue} 30%, transparent), transparent 72%), radial-gradient(ellipse 62% 46% at 50% 72%, color-mix(in srgb, ${red} 28%, transparent), transparent 72%)`,
          }}
        />
        <div className="relative flex h-full w-full flex-col items-center justify-center pb-32 pt-10">
          <div className="flex" style={{ gap: size.gap }}>
            {blueRoster.map(({ role, member }, index) => (
              <IntroBoldCard
                key={role}
                member={member}
                role={role}
                color={blue}
                index={index}
                teamTint={variant.boldTeamTint}
              />
            ))}
          </div>
          {/* 가운데 띠 — 팀 이름 · 막대 · VS · 막대 · 팀 이름. 막대는 팀 색에서 시작해 VS 쪽으로 옅어진다.
              양쪽 칸 폭을 같게 잡아 팀 이름 길이가 달라도 VS 가 한가운데 온다 */}
          <div
            className="grid h-[104px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-6"
            style={{ width: rowWidth }}
          >
            <div className="flex min-w-0 items-center gap-6">
              <p
                className="min-w-0 max-w-[520px] truncate text-[46px] font-black leading-[1.25]"
                style={{ color: blue }}
              >
                <TeamName team={match.blue} fallback="팀 미정" />
              </p>
              <span
                className="h-[3px] min-w-8 flex-1 rounded-full"
                style={{
                  background: `linear-gradient(90deg, ${blue}, color-mix(in srgb, ${blue} 12%, transparent))`,
                }}
              />
            </div>
            <div className="text-center">
              <p className="pl-[0.12em] text-[52px] font-black leading-none tracking-[0.12em] text-white/85">
                VS
              </p>
              <p className="mt-1.5 max-w-[520px] truncate text-base font-black text-white/50">
                {[
                  roomName,
                  roundLine(match, roundLabel),
                  series ? `${series.blue} : ${series.red}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <div className="flex min-w-0 items-center justify-end gap-6">
              <span
                className="h-[3px] min-w-8 flex-1 rounded-full"
                style={{
                  background: `linear-gradient(270deg, ${red}, color-mix(in srgb, ${red} 12%, transparent))`,
                }}
              />
              <p
                className="min-w-0 max-w-[520px] truncate text-right text-[46px] font-black leading-[1.25]"
                style={{ color: red }}
              >
                <TeamName team={match.red} fallback="팀 미정" />
              </p>
            </div>
          </div>
          <div className="flex" style={{ gap: size.gap }}>
            {redRoster.map(({ role, member }, index) => (
              <IntroBoldCard
                key={role}
                member={member}
                role={role}
                color={red}
                index={index + 5}
                teamTint={variant.boldTeamTint}
              />
            ))}
          </div>
        </div>
      </StageFrame>
    );
  }

  if (variant.layout === "minimal") {
    // 시안 h — 위 판은 블루, 아래 판은 레드. 두 판 사이에 방 제목 · 라운드
    return (
      <StageFrame accent={accent}>
        <div className="mx-auto flex h-full w-[1500px] flex-col justify-center pb-32 pt-[108px]">
          <IntroMinimalTeam
            team={match.blue}
            roster={blueRoster}
            color={blue}
            side="BLUE"
          />
          <div className="flex h-[52px] items-center justify-center gap-4">
            <span className="h-px w-40 bg-white/10" />
            <p className="max-w-[900px] truncate text-lg font-black text-white/55">
              {[
                roomName,
                roundLine(match, roundLabel),
                series ? `세트 스코어 ${series.blue} : ${series.red}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <span className="h-px w-40 bg-white/10" />
          </div>
          <IntroMinimalTeam
            team={match.red}
            roster={redRoster}
            color={red}
            side="RED"
          />
        </div>
      </StageFrame>
    );
  }

  if (variant.layout === "tall") {
    // 시안 b — 세로 카드 열 장. 왼쪽 다섯 장이 블루, 오른쪽 다섯 장이 레드, 가운데 VS
    return (
      <StageFrame accent={accent}>
        <div className="flex h-full w-full flex-col justify-center px-20 pb-32 pt-12">
          {head}
          <div className="mt-5 flex items-stretch gap-3">
            <div className="min-w-0 flex-1">
              <p
                className="truncate text-[44px] font-black leading-none"
                style={{ color: blue }}
              >
                <TeamName team={match.blue} fallback="팀 미정" />
              </p>
              <div className="mt-4 flex gap-2.5">
                {blueRoster.map(({ role, member }) => (
                  <IntroTallCard
                    key={role}
                    member={member}
                    role={role}
                    color={blue}
                  />
                ))}
              </div>
            </div>
            <div className="flex w-[92px] shrink-0 items-center justify-center pt-14">
              <span className="text-[56px] font-black leading-none text-white/30">
                VS
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p
                className="truncate text-right text-[44px] font-black leading-none"
                style={{ color: red }}
              >
                <TeamName team={match.red} fallback="팀 미정" />
              </p>
              <div className="mt-4 flex gap-2.5">
                {redRoster.map(({ role, member }) => (
                  <IntroTallCard
                    key={role}
                    member={member}
                    role={role}
                    color={red}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </StageFrame>
    );
  }

  return (
    <StageFrame accent={accent}>
      {/* 여백은 결과 스코어보드(BoardStage)와 같다 — 두 장면을 오갈 때 틀이 흔들리지 않게 */}
      <div className="flex h-full w-full flex-col px-20 pb-32 pt-[120px]">
        {/* 머리 — 가운데 정렬 */}
        <div
          className="text-center"
          style={{ animation: "nexus-result-rise 500ms ease-out both" }}
        >
          {roomName && (
            <p className="truncate text-[28px] font-black text-white/80">
              {roomName}
            </p>
          )}
          <p className="mt-1 pl-[0.3em] text-xl font-black tracking-[0.3em] text-white/45">
            {roundLine(match, roundLabel)}
          </p>
        </div>
        <div
          className="mt-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-10"
          style={{ animation: "nexus-result-rise 500ms ease-out 120ms both" }}
        >
          <IntroTeamHead
            team={match.blue}
            color={blue}
            align="right"
            showScore={!variant.lean || variant.leanScore}
          />
          <div className="text-center">
            <p className="text-[96px] font-black leading-none text-white/30">
              VS
            </p>
            {series && (
              <p className="mt-2 whitespace-nowrap text-lg font-black tabular-nums text-white/50">
                {series.bestOf}판 {Math.ceil(series.bestOf / 2)}선승 · 세트
                스코어 {series.blue} : {series.red}
              </p>
            )}
          </div>
          <IntroTeamHead
            team={match.red}
            color={red}
            align="left"
            showScore={!variant.lean || variant.leanScore}
          />
        </div>

        {/* 라인별 마주보기 — 가운데 칸에 라인 아이콘과 이름 */}
        <div className="mt-7 grid min-h-0 flex-1 content-center gap-2">
          {ROLE_ORDER.map((role, index) => {
            const b = blueRoster[index]?.member;
            const r = redRoster[index]?.member;
            const roleIcon = getRoleIcon(role);
            // 한 줄씩 차례로, 양쪽이 바깥에서 가운데로 들어온다
            const enter = (side: "left" | "right") => ({
              animation: `nexus-roster-in-${side} 520ms ease-out ${300 + index * 220}ms both`,
            });
            return (
              <div
                key={role}
                className="grid h-[108px] grid-cols-[minmax(0,1fr)_76px_minmax(0,1fr)] items-stretch gap-4"
              >
                <div className="grid min-w-0" style={enter("left")}>
                  <IntroLanePlayer
                    member={b}
                    role={role}
                    side="left"
                    color={blue}
                    badge={b ? match.badges?.[b.userId] : undefined}
                    ahead={
                      Number(b?.lineScore ?? 0) > Number(r?.lineScore ?? 0)
                    }
                    scorePct={scorePctOf(b?.lineScore)}
                  />
                </div>
                <div className="flex flex-col items-center justify-center border-x border-white/10">
                  {roleIcon && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={roleIcon}
                      alt=""
                      className="h-7 w-7 brightness-0 invert opacity-80"
                    />
                  )}
                  <span className="mt-1 text-sm font-black text-white/50">
                    {LANE_KO[role] ?? ""}
                  </span>
                </div>
                <div className="grid min-w-0" style={enter("right")}>
                  <IntroLanePlayer
                    member={r}
                    role={role}
                    side="right"
                    color={red}
                    badge={r ? match.badges?.[r.userId] : undefined}
                    ahead={
                      Number(r?.lineScore ?? 0) > Number(b?.lineScore ?? 0)
                    }
                    scorePct={scorePctOf(r?.lineScore)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </StageFrame>
  );
}

export function LineupOverlayScene({ snapshot }: { snapshot: any }) {
  const match = snapshot?.match;
  if (!match) return <div className="h-full w-full bg-transparent" />;

  return (
    <div className="relative h-full w-full overflow-hidden bg-transparent text-white">
      <style>{broadcastBgCss}</style>
      <div className="absolute inset-x-8 top-8 flex items-start justify-between gap-[460px]">
        <div className="w-[690px] border-y border-blue-400/35 bg-black/80 p-5 shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-sm">
          <MatchIntroTeam team={match.blue} side="left" badges={match.badges} />
        </div>
        <div className="w-[690px] border-y border-red-400/35 bg-black/80 p-5 shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-sm">
          <MatchIntroTeam team={match.red} side="right" badges={match.badges} />
        </div>
      </div>
    </div>
  );
}

function filledRoleCount(members: any[]) {
  const roles = new Set<string>();
  for (const member of members) {
    const role = roleKeyOf(member);
    if (role && ROLE_ORDER.includes(role)) roles.add(role);
  }
  return roles.size;
}

function RoleSlot({
  role,
  member,
  compact = false,
}: {
  role: string;
  member?: any;
  compact?: boolean;
}) {
  const roleTier = member?.roleTiers?.find(
    (entry: any) => normalizeRole(entry.role) === role,
  );
  const badge = member
    ? tierBadge(
        roleTier?.tier ?? member.tier,
        roleTier?.rank ?? member.rank,
        roleTier?.lp ?? member.lp,
      )
    : null;

  return (
    <div
      className={`grid min-w-0 ${compact ? "grid-cols-[44px_minmax(0,1fr)]" : "grid-cols-[52px_minmax(0,1fr)]"} items-center bg-white/[0.045] ${
        compact ? "gap-2 px-2.5 py-2" : "gap-3 px-3.5 py-3"
      }`}
    >
      <div className="flex items-center gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={getRoleIcon(role) ?? undefined}
          alt=""
          width={compact ? 16 : 20}
          height={compact ? 16 : 20}
          className={`brightness-0 invert ${member ? "opacity-90" : "opacity-28"}`}
        />
        <span
          className={`font-black uppercase text-white/62 ${compact ? "text-[10px]" : "text-xs"}`}
        >
          {ROLE_NAMES[role]}
        </span>
      </div>

      {member ? (
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className={`${compact ? "h-7 w-7" : "h-9 w-9"} shrink-0 overflow-hidden rounded-full bg-white/10`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={member.avatar || "/images/placeholders/non-avatar-64.png"}
              alt=""
              className={`${compact ? "h-7 w-7" : "h-9 w-9"} rounded-full object-cover`}
            />
          </div>
          <span className="min-w-0 flex-1">
            <p
              className={`truncate font-black text-white ${compact ? "text-sm" : "text-base"}`}
            >
              <PlayerName player={member} />
            </p>
            {badge && (
              <p
                className={`truncate font-black ${compact ? "text-[9px]" : "text-[10px]"}`}
                style={{ color: badge.color }}
              >
                {badge.text}
              </p>
            )}
          </span>
        </div>
      ) : (
        <p
          className={`truncate font-black uppercase tracking-[0.12em] text-white/24 ${compact ? "text-[10px]" : "text-xs"}`}
        >
          Waiting
        </p>
      )}
    </div>
  );
}

function RoleSelectionTeam({
  team,
  accent,
  compact = false,
}: {
  team: any;
  accent: string;
  compact?: boolean;
}) {
  const members: any[] = team?.members ?? [];
  const color = team?.color ?? accent;
  const memberByRole = new Map<string, any>();
  const waitingMembers: any[] = [];

  for (const member of members) {
    const role = roleKeyOf(member);
    if (role && ROLE_ORDER.includes(role) && !memberByRole.has(role)) {
      memberByRole.set(role, member);
    } else {
      waitingMembers.push(member);
    }
  }

  const filledRoles = ROLE_ORDER.filter((role) => memberByRole.has(role));

  return (
    <section
      className="min-w-0 overflow-hidden border-t-2 bg-black/34"
      style={{ borderTopColor: color }}
    >
      <div
        className={`flex items-center justify-between px-5 ${compact ? "py-2" : "py-3"}`}
        style={{ background: `${color}12` }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="h-3 w-3 shrink-0" style={{ background: color }} />
          <p className="truncate text-xl font-black text-white">
            <TeamName team={team} fallback="팀" />
          </p>
        </div>
        <span className="text-xs font-black text-white/42">
          {filledRoles.length}/5 선택 완료
        </span>
      </div>

      <div className={`grid ${compact ? "gap-2 p-3" : "gap-3 p-4"}`}>
        {ROLE_ORDER.map((role) => (
          <RoleSlot
            key={role}
            role={role}
            member={memberByRole.get(role)}
            compact={compact}
          />
        ))}

        {waitingMembers.length > 0 && (
          <div className="flex min-w-0 flex-wrap gap-1.5 pt-1">
            {waitingMembers.map((member) => (
              <span
                key={member.id ?? member.userId ?? member.username}
                className="max-w-[150px] truncate bg-white/[0.04] px-2 py-1 text-[10px] font-black text-white/36"
              >
                <PlayerName player={member} />
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function RoleSelectionScene({ snapshot }: { snapshot: any }) {
  const accent = accentOf(snapshot);
  const teams: any[] = snapshot?.teams ?? [];
  const assigned = teams.reduce(
    (sum, team) => sum + filledRoleCount(team.members ?? []),
    0,
  );
  const total = teams.length * ROLE_ORDER.length;
  const progress = Math.max(
    0,
    Math.min(100, (assigned / Math.max(total, 1)) * 100),
  );
  const teamColumns = Math.min(Math.max(teams.length, 1), 4);
  const compactTeams =
    teams.length > 2 || teams.some((team) => (team.members ?? []).length >= 5);

  return (
    <StageFrame accent={accent}>
      <div
        className={`flex h-full w-full flex-col px-24 ${compactTeams ? "py-14" : "py-24"}`}
      >
        <div
          className={`${compactTeams ? "mb-5" : "mb-8"} flex items-end justify-between`}
        >
          <div>
            <HudLabel color={accent}>ROLE SELECTION</HudLabel>
            <h1 className="mt-2 text-[68px] font-black uppercase leading-none text-white">
              역할 선택
            </h1>
            <p className="mt-3 text-lg font-black text-white/42">
              원하는 포지션을 선택하세요. 선택된 포지션은 팀 내에서 잠깁니다.
            </p>
          </div>
          <div className="w-[360px] text-right">
            <p className="text-sm font-black uppercase tracking-[0.28em] text-white/34">
              Locked
            </p>
            <p className="mt-1 text-4xl font-black text-white">
              {assigned}/{total}
            </p>
            <div className="mt-3 h-1.5 bg-white/10">
              <div
                className="h-full"
                style={{ width: `${progress}%`, background: accent }}
              />
            </div>
          </div>
        </div>

        <div
          className={`grid min-h-0 flex-1 content-center ${compactTeams ? "gap-3" : "gap-5"}`}
          style={{
            gridTemplateColumns: `repeat(${teamColumns}, minmax(0, 1fr))`,
          }}
        >
          {teams.map((team) => (
            <RoleSelectionTeam
              key={team.id ?? team.name}
              team={team}
              accent={accent}
              compact={compactTeams}
            />
          ))}
        </div>
      </div>
    </StageFrame>
  );
}

/** 대진표 부제 — 방 이름 · N팀 토너먼트 */
function bracketSubtitle(snapshot: any, matches: any[]) {
  const teamIds = new Set<string>();
  for (const m of matches) {
    if (m.blue?.id) teamIds.add(m.blue.id);
    if (m.red?.id) teamIds.add(m.red.id);
  }
  const teamCount = Math.max(snapshot?.teams?.length ?? 0, teamIds.size);
  const isDouble = matches.some((m) => m.bracketType === "DOUBLE_ELIMINATION");
  const kind = isDouble ? "더블 엘리미네이션" : "토너먼트";
  return [snapshot?.room?.name, teamCount > 0 ? `${teamCount}팀 ${kind}` : kind]
    .filter(Boolean)
    .join(" · ");
}

/** 방송 대진표 장면 — 시안 C1. 배경은 꾸미기 배경(StageFrame), 판은 BracketBoard */
export function BracketScene({ snapshot }: { snapshot: any }) {
  const accent = accentOf(snapshot);
  const { settings } = useBroadcastLook();
  const matches: any[] = snapshot?.matches ?? [];
  const focusMatchId = snapshot?.focusMatchId ?? null;
  const focus =
    matches.length > 0 ? focusOf(layoutBracket(matches), focusMatchId) : null;
  const teamName = (team: any) =>
    team ? teamDisplayName(team, settings.teamLabel) || "미정" : "미정";

  return (
    <StageFrame accent={accent}>
      <BracketHeader
        english={{
          title: "BRACKET",
          right:
            focus?.match.status === "IN_PROGRESS"
              ? "NOW PLAYING"
              : "SELECTED MATCH",
        }}
        title="대진표"
        sub={bracketSubtitle(snapshot, matches)}
        right={
          focus
            ? {
                label:
                  focus.match.status === "IN_PROGRESS"
                    ? "지금 경기"
                    : "선택한 경기",
                value: (
                  <>
                    {focus.label.ko}
                    {focus.label.ko.endsWith("결승")
                      ? ""
                      : ` ${focus.index}경기`}
                    {" · "}
                    <i className="not-italic" style={{ color: accent }}>
                      {teamName(focus.match.blue)} vs{" "}
                      {teamName(focus.match.red)}
                    </i>
                  </>
                ),
              }
            : null
        }
      />
      {matches.length === 0 ? (
        <div className="absolute inset-x-0 top-[370px] bottom-[150px] flex items-center justify-center">
          <p className="text-3xl font-semibold text-white/40">
            대진표가 아직 만들어지지 않았어요
          </p>
        </div>
      ) : (
        <BracketBoard
          matches={matches}
          accent={accent}
          focusMatchId={focusMatchId}
        />
      )}
    </StageFrame>
  );
}

/** 토너먼트 종료 후: 마지막 한 경기 대신 우승 팀과 완료된 전체 대진을 유지한다. */
export function TournamentSummaryScene({ snapshot }: { snapshot: any }) {
  const accent = accentOf(snapshot);
  const { settings } = useBroadcastLook();
  const matches: any[] = snapshot?.matches ?? [];
  const completed = matches.filter((match) => match.winnerId);
  const finalMatch =
    completed.find((match) => match.bracketRound === "GF") ??
    [...completed].sort(
      (a, b) =>
        Number(b.round ?? 0) - Number(a.round ?? 0) ||
        Number(b.matchNumber ?? 0) - Number(a.matchNumber ?? 0),
    )[0];
  const winner =
    finalMatch?.winnerId === finalMatch?.blue?.id
      ? finalMatch.blue
      : finalMatch?.winnerId === finalMatch?.red?.id
        ? finalMatch.red
        : null;

  return (
    <StageFrame accent={accent}>
      <BracketHeader
        english={{ title: "TOURNAMENT COMPLETE", right: "CHAMPION" }}
        title="최종 결과"
        sub={bracketSubtitle(snapshot, matches)}
        right={{
          label: "우승",
          value: (
            <i className="not-italic" style={{ color: accent }}>
              {winner
                ? teamDisplayName(winner, settings.teamLabel) || "우승 팀"
                : "결과 집계 중"}
            </i>
          ),
        }}
      />
      {matches.length === 0 ? (
        <div className="absolute inset-x-0 top-[370px] bottom-[150px] flex items-center justify-center">
          <p className="text-3xl font-semibold text-white/40">
            완료된 대진이 없어요
          </p>
        </div>
      ) : (
        <BracketBoard
          matches={matches}
          accent={accent}
          focusMatchId={finalMatch?.id ?? null}
        />
      )}
    </StageFrame>
  );
}

function RevealMemberRow({
  member,
  teamColor,
  isCaptain,
  justSwapped = false,
}: {
  member: any;
  teamColor: string;
  isCaptain: boolean;
  /** 자동 밸런스 검토 중 이 라인 자리에 방금 다른 사람이 들어왔다 */
  justSwapped?: boolean;
}) {
  // 대기화면과 같은 배지 규칙을 써서 방송 전체의 티어 표기를 통일한다
  const badge = tierBadge(member.tier, member.rank, member.lp);
  // 자동 밸런스 검토처럼 라인이 배정된 로스터는 라인 아이콘을 함께 보여준다
  const roleIcon = member.assignedRole
    ? getRoleIcon(member.assignedRole)
    : null;

  return (
    // 프레임리스: 테두리·배경 없이, 행 자체를 실하게 만들어 내용이 곧 블록이 되게 한다.
    // 아바타를 키우고 이름/티어를 2행으로 쌓으면 행 하나가 덩어리로 읽혀서
    // 세로를 꽉 채워도 흩어져 보이지 않는다.
    <div
      className="relative flex h-full min-h-0 w-full items-center gap-4 rounded-xl"
      style={
        justSwapped
          ? {
              animation: "bc-lane-swap 2.4s ease-out",
              ["--bc-swap" as string]: `${teamColor}55`,
            }
          : undefined
      }
    >
      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full bg-white/10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={member.avatar || "/images/placeholders/non-avatar-64.png"}
          alt=""
          className="h-14 w-14 rounded-full object-cover"
        />
      </div>
      {roleIcon && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={roleIcon}
          alt={member.assignedRole}
          className="h-6 w-6 shrink-0 brightness-0 invert opacity-70"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col justify-center leading-tight">
        <p className="truncate text-2xl font-black text-white">
          <PlayerName player={member} />
          {isCaptain && (
            <span
              className="ml-2 align-middle text-sm font-black"
              style={{ color: teamColor }}
            >
              C
            </span>
          )}
        </p>
        <span
          className="mt-0.5 flex items-center gap-1.5 text-sm font-black"
          style={{ color: badge.color }}
        >
          {badge.icon && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={badge.icon}
              alt=""
              width={18}
              height={18}
              className="shrink-0"
            />
          )}
          <span className="truncate">{badge.text}</span>
        </span>
      </div>
      <div className="flex flex-shrink-0 items-center">
        {member.soldPrice != null ? (
          <span className="text-2xl font-black" style={{ color: teamColor }}>
            {member.soldPrice}
            <span className="ml-0.5 text-sm opacity-60">P</span>
          </span>
        ) : member.lineScore != null ? (
          <div className="text-right">
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/35">
              Line Score
            </p>
            <p
              className="text-2xl font-black tabular-nums"
              style={{ color: teamColor }}
            >
              {Number(member.lineScore).toFixed(1)}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * 자동 밸런스 2팀 대진 — 같은 라인끼리 가운데 라인 아이콘을 사이에 두고 마주 본다.
 * 게임 로비처럼 "이 줄은 미드 맞대결"이 한눈에 읽히게 하는 것이 목적이다.
 * 교체가 일어나면 바뀐 라인 카드가 팀 컬러로 번쩍인다.
 */
function LaneFaceOff({
  teams,
  accent,
  swappedSlots,
}: {
  teams: any[];
  accent: string;
  swappedSlots: Set<string>;
}) {
  const [left, right] = teams;
  const leftColor = left?.color || "#3B82F6";
  const rightColor = right?.color || "#EF4444";
  const byRole = (team: any) => {
    const map = new Map<string, any>();
    for (const member of team?.members ?? []) {
      const role = normalizeRole(member.assignedRole);
      if (role) map.set(role, member);
    }
    return map;
  };
  const leftByRole = byRole(left);
  const rightByRole = byRole(right);
  const gap =
    typeof left?.balanceTotal === "number" &&
    typeof right?.balanceTotal === "number"
      ? Math.abs(left.balanceTotal - right.balanceTotal)
      : null;

  return (
    <div className="mt-2 flex min-h-0 flex-1 flex-col gap-4">
      {/* 팀 머리 — 양 끝에 팀명·팀 점수, 가운데 점수 차 */}
      <div className="grid grid-cols-[1fr_168px_1fr] items-end gap-6">
        <FaceOffTeamHead team={left} color={leftColor} side="left" />
        <div className="text-center">
          <p className="text-5xl font-black italic tracking-tight text-white/90">
            VS
          </p>
          {gap !== null && (
            <p className="mt-1 text-sm font-black tabular-nums text-white/45">
              차이 <span style={{ color: accent }}>{gap.toFixed(1)}</span>
            </p>
          )}
        </div>
        <FaceOffTeamHead team={right} color={rightColor} side="right" />
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-5 gap-3">
        {ROLE_ORDER.map((role) => {
          const roleIcon = getRoleIcon(role);
          return (
            <div
              key={role}
              className="grid min-h-0 grid-cols-[1fr_168px_1fr] items-stretch gap-6"
            >
              <FaceOffCard
                member={leftByRole.get(role)}
                team={left}
                color={leftColor}
                side="left"
                swapped={swappedSlots.has(`${left?.id}:${role}`)}
              />
              {/* 가운데 라인 축 — 위아래 줄을 잇는 얇은 선 위에 라인 아이콘 */}
              <div className="relative flex flex-col items-center justify-center gap-1.5">
                <span className="absolute inset-y-[-8px] left-1/2 w-px -translate-x-1/2 bg-white/10" />
                <span
                  className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-white/15 bg-[#0B0D11]"
                  style={{ boxShadow: `0 0 28px ${accent}33` }}
                >
                  {roleIcon && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={roleIcon}
                      alt={role}
                      className="h-9 w-9 brightness-0 invert"
                    />
                  )}
                </span>
                <span className="relative rounded bg-[#0B0D11] px-1.5 text-xs font-black tracking-[0.3em] text-white/55">
                  {ROLE_NAMES[role] ?? role}
                </span>
              </div>
              <FaceOffCard
                member={rightByRole.get(role)}
                team={right}
                color={rightColor}
                side="right"
                swapped={swappedSlots.has(`${right?.id}:${role}`)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FaceOffTeamHead({
  team,
  color,
  side,
}: {
  team: any;
  color: string;
  side: "left" | "right";
}) {
  return (
    <div
      className={`flex items-end gap-5 ${side === "right" ? "flex-row-reverse text-right" : ""}`}
    >
      <span
        className="mb-1.5 h-10 w-1.5 shrink-0 rounded-full"
        style={{ background: color, boxShadow: `0 0 18px ${color}` }}
      />
      <p
        className="min-w-0 flex-1 truncate text-4xl font-black text-white"
        style={{ textShadow: `0 0 28px ${color}66` }}
      >
        <TeamName team={team} />
      </p>
      {team?.balanceTotal != null && (
        <div className="shrink-0">
          <p className="text-[11px] font-black uppercase tracking-[0.16em] text-white/35">
            Team Score
          </p>
          <p className="text-4xl font-black tabular-nums" style={{ color }}>
            {Number(team.balanceTotal).toFixed(1)}
          </p>
        </div>
      )}
    </div>
  );
}

function FaceOffCard({
  member,
  team,
  color,
  side,
  swapped,
}: {
  member: any;
  team: any;
  color: string;
  side: "left" | "right";
  swapped: boolean;
}) {
  const inward = side === "left" ? "90deg" : "270deg";
  if (!member) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-dashed border-white/15 text-lg font-black text-white/25">
        비어 있음
      </div>
    );
  }
  const role = normalizeRole(member.assignedRole);
  // 배정 라인 티어가 있으면 그것, 없으면 솔로랭크
  const roleTier = (member.roleTiers ?? []).find(
    (entry: any) => normalizeRole(entry.role) === role,
  );
  const badge = roleTier
    ? tierBadge(roleTier.tier, roleTier.rank, null)
    : tierBadge(member.tier, member.rank, null);
  const champions: string[] = (member.championPreferences ?? [])
    .filter((entry: any) => normalizeRole(entry.role) === role)
    .sort((a: any, b: any) => a.order - b.order)
    .slice(0, 3)
    .map((entry: any) => entry.championId);
  const isCaptain = member.userId === team?.captainId;

  return (
    <div
      className={`relative flex min-h-0 items-center gap-5 overflow-hidden rounded-2xl border px-6 ${
        side === "right" ? "flex-row-reverse text-right" : ""
      }`}
      style={{
        borderColor: `${color}55`,
        // 바깥쪽이 진하고 가운데(맞대결 축)로 갈수록 옅어진다
        background: `linear-gradient(${inward}, ${color}40, ${color}0f 70%, rgba(11,13,17,0.6))`,
        ...(swapped
          ? {
              animation: "bc-lane-swap 2.4s ease-out",
              ["--bc-swap" as string]: `${color}88`,
            }
          : null),
      }}
    >
      {/* 바깥 가장자리 팀 컬러 띠 */}
      <span
        className={`absolute inset-y-0 w-1.5 ${side === "left" ? "left-0" : "right-0"}`}
        style={{ background: color }}
      />
      <div
        className="h-[72px] w-[72px] shrink-0 overflow-hidden rounded-full bg-white/10"
        style={{ boxShadow: `0 0 0 3px ${color}aa` }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={member.avatar || "/images/placeholders/non-avatar-64.png"}
          alt=""
          className="h-full w-full object-cover"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 leading-tight">
        <p
          className={`flex min-w-0 items-center gap-2 ${side === "right" ? "flex-row-reverse" : ""}`}
        >
          <span className="truncate text-[28px] font-black text-white">
            <PlayerName player={member} />
          </span>
          {isCaptain && (
            <span
              className="shrink-0 rounded px-1.5 py-0.5 text-xs font-black text-black"
              style={{ background: color }}
            >
              C
            </span>
          )}
        </p>
        <div
          className={`flex items-center gap-3 ${side === "right" ? "flex-row-reverse" : ""}`}
        >
          <span
            className={`flex items-center gap-1.5 text-base font-black ${side === "right" ? "flex-row-reverse" : ""}`}
            style={{ color: badge.color }}
          >
            {badge.icon && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={badge.icon} alt="" width={22} height={22} />
            )}
            {badge.text}
          </span>
          {champions.length > 0 && (
            <span
              className={`flex items-center gap-1 ${side === "right" ? "flex-row-reverse" : ""}`}
            >
              {champions.map((championId) => {
                const url = getChampionIconUrl(championId);
                return url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    key={championId}
                    src={url}
                    alt={championId}
                    className="h-8 w-8 rounded-md border border-white/15 object-cover"
                  />
                ) : null;
              })}
            </span>
          )}
        </div>
      </div>
      {member.lineScore != null && (
        <div className="shrink-0">
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/40">
            Line Score
          </p>
          <p className="text-[34px] font-black tabular-nums text-white">
            {Number(member.lineScore).toFixed(1)}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * 팀 공개(reveal) 장면 — 팀 확정(DRAFT_COMPLETED) 시점의 최종 로스터 소개.
 * 자동배정/수동편성 모드에서는 드래프트 과정이 없어 이 장면이 유일한 팀 소개다.
 * 경매 방이면 낙찰가를 함께 표시한다.
 */
export function TeamRevealScene({ snapshot }: { snapshot: any }) {
  const accent = accentOf(snapshot);
  const teams: any[] = snapshot?.teams ?? [];
  const roomName = snapshot?.room?.name ?? "";
  const isAutoBalanceReview =
    snapshot?.room?.teamMode === "AUTO_BALANCE" &&
    (snapshot?.room?.status === "DRAFT_COMPLETED" ||
      snapshot?.room?.status === "ROLE_SELECTION");

  // 검토 중 핵심 지표 — 방장 화면과 같은 값을 시청자도 본다.
  // 재편성·교체가 일어나면 폴링 주기(5초) 안에 갱신된다.
  const totals = teams
    .map((team) => team.balanceTotal)
    .filter((total: unknown): total is number => typeof total === "number");
  const scoreGap =
    isAutoBalanceReview && totals.length > 1 && totals.length === teams.length
      ? Math.max(...totals) - Math.min(...totals)
      : null;
  const rerollCount = snapshot?.room?.autoBalanceRerollCount ?? 0;

  // 자동 밸런스는 팀장이 아무 라인이나 될 수 있다. 팀장을 맨 위에 올리면
  // 교체할 때마다 행 순서가 흔들려 팀끼리 라인 줄이 안 맞는다.
  // 그래서 자동 밸런스 방은 팀장과 상관없이 라인 순으로만 세운다.
  // 같은 줄 = 같은 라인이라, 교체하면 그 사람이 자기 라인 줄로 들어간다.
  const laneLayout = snapshot?.room?.teamMode === "AUTO_BALANCE";

  // 교체 감지: 팀·라인 자리마다 누가 있었는지 기억했다가 바뀐 자리를 잠깐 강조한다.
  // (첫 화면은 비교 대상이 없으니 강조하지 않는다)
  const slotOwnersRef = useRef<Map<string, string> | null>(null);
  const [swappedSlots, setSwappedSlots] = useState<Set<string>>(new Set());
  const slotSignature = laneLayout
    ? teams
        .flatMap((team) =>
          (team.members ?? []).map(
            (member: any) =>
              `${team.id}:${member.assignedRole ?? "-"}=${member.userId}`,
          ),
        )
        .sort()
        .join("|")
    : "";
  useEffect(() => {
    if (!laneLayout) return;
    const next = new Map<string, string>();
    for (const team of teams) {
      for (const member of team.members ?? []) {
        if (member.assignedRole) {
          next.set(`${team.id}:${member.assignedRole}`, member.userId);
        }
      }
    }
    const previous = slotOwnersRef.current;
    slotOwnersRef.current = next;
    if (!previous) return;
    const changed = new Set<string>();
    next.forEach((userId, slot) => {
      const before = previous.get(slot);
      if (before && before !== userId) changed.add(slot);
    });
    if (changed.size === 0) return;
    setSwappedSlots(changed);
    const timer = setTimeout(() => setSwappedSlots(new Set()), 2400);
    return () => clearTimeout(timer);
  }, [slotSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  // 2팀 롤 자동 밸런스는 라인 맞대결 화면으로 보여준다.
  // 3팀 이상은 마주 볼 상대가 없어 기존 팀 칸 배치(라인 순 정렬)를 쓴다.
  const faceOff =
    laneLayout &&
    teams.length === 2 &&
    teams.every((team) =>
      (team.members ?? []).every((member: any) =>
        ROLE_ORDER.includes(normalizeRole(member.assignedRole) ?? ""),
      ),
    );

  // 팀마다 인원이 달라도 행 높이를 맞추기 위해 최대 인원 기준으로 트랙을 잡는다.
  // (1fr 트랙이라 남는 세로 공간 없이 패널을 꽉 채운다)
  const maxMembers = Math.max(
    1,
    ...teams.map((team) => (team.members ?? []).length),
  );

  // 팀이 늘어나면 한 줄로는 패널 폭이 모자라 행 내용이 밖으로 넘친다.
  // 4팀부터 2줄로 개행해 폭을 확보한다.
  const columns =
    teams.length <= 3 ? Math.max(teams.length, 1) : Math.ceil(teams.length / 2);
  const rows = Math.ceil(teams.length / Math.max(columns, 1));

  // 확보한 칸에 맞춰 패널을 통째로 축소한다. 개별 요소를 따로 줄이지 않고
  // transform 으로 비율을 유지한 채 줄여야 여백·테두리까지 같이 작아진다.
  // 기준(scale 1)은 3열 1행 — 이때 패널 폭이 원래 디자인 폭과 같다.
  const panelScale = Math.min(1, (3 / columns) * (rows > 1 ? 0.62 : 1));

  return (
    <StageFrame accent={accent}>
      {/* 라인 교체 강조 — 팀 컬러 빛이 행 뒤에서 번졌다 사라진다 */}
      <style>{`
        @keyframes bc-lane-swap {
          0% { background: var(--bc-swap); box-shadow: 0 0 0 2px var(--bc-swap); transform: translateX(10px); }
          25% { transform: translateX(0); }
          100% { background: transparent; box-shadow: 0 0 0 0 transparent; }
        }
      `}</style>
      <div className="flex h-full w-full flex-col px-24 pb-36 pt-16">
        <div className="flex items-end justify-between gap-8">
          <div className="min-w-0">
            <HudLabel color={accent}>
              {isAutoBalanceReview ? "AUTO BALANCE REVIEW" : "TEAMS LOCKED IN"}
            </HudLabel>
            <p className="mt-2 truncate text-5xl font-black">{roomName}</p>
          </div>
          {isAutoBalanceReview && (scoreGap !== null || rerollCount > 0) ? (
            <div className="flex flex-shrink-0 items-end gap-10 text-right">
              {rerollCount > 0 && (
                <div>
                  <p className="text-[11px] font-black uppercase tracking-[0.16em] text-white/35">
                    Rerolls
                  </p>
                  <p className="text-4xl font-black tabular-nums text-white/60">
                    {rerollCount}
                  </p>
                </div>
              )}
              {scoreGap !== null && !faceOff && (
                <div>
                  <p className="text-[11px] font-black uppercase tracking-[0.16em] text-white/35">
                    Score Gap
                  </p>
                  <p
                    className="text-4xl font-black tabular-nums"
                    style={{ color: accent }}
                  >
                    {scoreGap.toFixed(1)}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <p className="flex-shrink-0 text-3xl font-black text-white/45">
              {teams.length} TEAMS
            </p>
          )}
        </div>

        <HudRule color={accent} />

        {faceOff ? (
          <LaneFaceOff
            teams={teams}
            accent={accent}
            swappedSlots={swappedSlots}
          />
        ) : (
          <div
            className="grid min-h-0 flex-1 gap-x-14 gap-y-10"
            style={{
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
            }}
          >
            {teams.map((team) => {
              const teamColor = team.color || accent;
              // 소개 순서: 팀장 → 라인 순(탑·정글·미드·원딜·서포) → 역할 미정
              // 기존에는 DB가 돌려주는 순서(경매 낙찰 순 등)를 그대로 써서
              // orderBy 가 없는 만큼 조회마다 순서가 달라질 수 있었다.
              const roleRank = (member: any) => {
                const index = ROLE_ORDER.indexOf(member.assignedRole);
                return index === -1 ? ROLE_ORDER.length : index;
              };
              const members = [...(team.members ?? [])].sort((a, b) => {
                // 자동 밸런스는 라인 줄을 맞추려고 팀장 우선을 쓰지 않는다
                if (!laneLayout) {
                  const aCaptain = a.userId === team.captainId ? 0 : 1;
                  const bCaptain = b.userId === team.captainId ? 0 : 1;
                  if (aCaptain !== bCaptain) return aCaptain - bCaptain;
                }

                const byRole = roleRank(a) - roleRank(b);
                if (byRole !== 0) return byRole;

                // 라인까지 같으면 닉네임으로 고정해 순서가 흔들리지 않게 한다
                return String(a.username ?? "").localeCompare(
                  String(b.username ?? ""),
                  "ko",
                );
              });
              return (
                <div key={team.id} className="min-w-0 overflow-hidden">
                  {/* 축소 레이어: 실제 칸보다 1/scale 만큼 크게 그린 뒤 통째로 줄인다.
                    폰트·아바타·여백·테두리가 같은 비율로 작아진다. */}
                  <div
                    className="flex"
                    style={{
                      width: `${100 / panelScale}%`,
                      height: `${100 / panelScale}%`,
                      transform: `scale(${panelScale})`,
                      transformOrigin: "top left",
                    }}
                  >
                    {/* 색 면·스파인이 로스터보다 넓으면 오른쪽이 비어 보인다.
                      축소율과 무관하게 화면상 폭이 일정하도록 상한을 보정한다. */}
                    <div
                      className="relative flex w-full min-w-0 flex-col py-2 pl-6 pr-5"
                      style={{ maxWidth: `${Math.round(520 / panelScale)}px` }}
                    >
                      {/* 팀 스파인: 블록의 세로 범위를 팀 컬러로 잡아준다.
                        테두리 대신 이 한 줄이 "여기부터 여기까지 한 팀"을 말한다. */}
                      <span
                        className="absolute inset-y-0 left-0 w-[3px]"
                        style={{
                          background: `linear-gradient(180deg, ${teamColor}, ${teamColor}33)`,
                        }}
                      />
                      {/* 팀명을 로스터와 같은 좌측 정렬선에 붙여 제목이 뜨지 않게 한다 */}
                      <div className="flex items-end justify-between gap-4">
                        <p
                          className="min-w-0 truncate text-3xl font-black tracking-wide text-white"
                          style={{ textShadow: `0 0 24px ${teamColor}55` }}
                        >
                          <TeamName team={team} />
                        </p>
                        {team.balanceTotal != null && (
                          <div className="shrink-0 text-right">
                            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/35">
                              Team Score
                            </p>
                            <p
                              className="text-2xl font-black tabular-nums"
                              style={{ color: teamColor }}
                            >
                              {Number(team.balanceTotal).toFixed(1)}
                            </p>
                          </div>
                        )}
                      </div>
                      <div
                        // 행이 덩어리로 읽히므로 1fr 로 세로를 꽉 채운다
                        className="mt-4 grid min-h-0 flex-1 gap-3"
                        style={{
                          gridTemplateRows: `repeat(${maxMembers}, minmax(0, 1fr))`,
                        }}
                      >
                        {members.map((member) => (
                          <RevealMemberRow
                            key={member.userId}
                            member={member}
                            teamColor={teamColor}
                            isCaptain={member.userId === team.captainId}
                            justSwapped={swappedSlots.has(
                              `${team.id}:${member.assignedRole}`,
                            )}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </StageFrame>
  );
}

export function RoomScene({ snapshot }: { snapshot: any }) {
  const status = snapshot?.room?.status;
  const teamMode = snapshot?.room?.teamMode;
  // "AUCTION"은 RoomStatus enum에 없는 값 — 경매 단계는 DRAFT + teamMode로 판별한다.
  if (status === "DRAFT" && teamMode === "AUCTION") {
    return <AuctionScene snapshot={snapshot} />;
  }
  return <WaitingScene snapshot={snapshot} />;
}
