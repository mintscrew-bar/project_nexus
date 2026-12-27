"use client";

import React, { useCallback, useRef, useState } from "react";
import { TierBadge } from "@/components/domain";
import { PlayerHoverCard } from "@/components/domain/PlayerHoverCard";
import { PlayerProfileModal } from "@/components/domain/PlayerProfileModal";
import { PositionIcon } from "@/app/[game]/tournaments/[id]/lobby/_components/icons";
import { PortraitParticipantCard } from "@/app/[game]/tournaments/[id]/lobby/_components/PortraitParticipantCard";
import { useCosmeticLoadouts } from "@/components/cosmetics/useCosmeticLoadouts";
import { useInhouseSummaries } from "@/hooks/useInhouseSummaries";
import { Crown, Users, Swords } from "lucide-react";
import { cn } from "@/lib/utils";
import { useResetOn } from "@/hooks/useResetOn";

interface Player {
  id: string;
  username: string;
  tier?: string;
  rank?: string;
  mmr?: number;
  position?: string;
}

interface Team {
  id: string;
  name: string;
  captainId: string;
  color?: string | null;
  members: Player[];
}

interface DraftState {
  roomId: string;
  teams: Team[];
  availablePlayers: Player[];
  pickOrder: string[];
  currentPickIndex: number;
  currentTeamId: string | null;
  timerEnd: number;
  status: "WAITING" | "IN_PROGRESS" | "COMPLETED";
}

interface DraftBoardProps {
  draftState: DraftState;
  currentUserId?: string;
  onMakePick: (playerId: string) => void | Promise<void>;
  disabled?: boolean;
  /**
   * 방 참가자 목록(`roomApi.getRoom` 의 participants). 선수 카드가 대기실 카드를 그대로 쓰므로
   * 사진·라이엇 이름·주/부 라인·방장 조정 티어를 여기서 읽는다. 아직 못 받았으면 드래프트 상태의
   * 이름·티어·라인만으로 그린다.
   */
  participants?: any[];
  /** 상단 바 오른쪽 끝에 놓을 것 — 연결 상태·내전 종료 버튼 */
  headerRight?: React.ReactNode;
}

/** 팀 색이 없을 때 픽 순서 점에 쓰는 색 */
const FALLBACK_TEAM_COLOR = "#667EEA";

export function DraftBoard({
  draftState,
  currentUserId,
  onMakePick,
  disabled = false,
  participants,
  headerRight,
}: DraftBoardProps) {
  const [timeLeft, setTimeLeft] = React.useState(0);
  // 차례가 바뀌면 고른 선수·지명 중 표시를 비운다(효과 없이 — useResetOn)
  const [selectedPlayer, setSelectedPlayer] = useResetOn<string | null>(
    null,
    draftState.currentTeamId,
  );
  const [isPicking, setIsPicking] = useResetOn(false, draftState.currentTeamId);
  const [hoveredPlayer, setHoveredPlayer] = useState<{
    userId: string;
    rect: DOMRect;
  } | null>(null);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  // 모바일(<lg)에서 매물/팀 탭 전환
  const [mobileTab, setMobileTab] = useState<"pool" | "teams">("pool");
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHoverClose = useCallback(() => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
  }, []);

  const scheduleHoverClose = useCallback(() => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => setHoveredPlayer(null), 80);
  }, []);

  const handlePlayerHover = useCallback(
    (userId: string, el: HTMLElement) => {
      cancelHoverClose();
      const rect = el.getBoundingClientRect();
      hoverTimerRef.current = setTimeout(
        () => setHoveredPlayer({ userId, rect }),
        300,
      );
    },
    [cancelHoverClose],
  );

  // 선수 카드(대기실 카드)에 넘길 참가자 정보 — 방 참가자 목록에서 찾고, 없으면 드래프트 상태로 만든다
  const participantByUserId = React.useMemo(() => {
    const map = new Map<string, any>();
    for (const participant of participants ?? []) {
      if (participant?.userId) map.set(participant.userId, participant);
    }
    return map;
  }, [participants]);
  const toCardParticipant = (player: Player) =>
    participantByUserId.get(player.id) ?? {
      id: player.id,
      userId: player.id,
      username: player.username,
      avatar: null,
      riotAccount: {
        gameName: player.username,
        tier: player.tier,
        rank: player.rank,
        mainRole:
          player.position && player.position !== "FLEX"
            ? player.position.toUpperCase()
            : null,
        subRole: null,
      },
    };
  const poolIds = draftState.availablePlayers.map((player) => player.id);
  // 카드 장식·닉네임 글꼴과 전적 줄(판·승률·KDA) — 남은 선수 것만 한 번에 읽는다
  const loadouts = useCosmeticLoadouts(poolIds);
  const summaries = useInhouseSummaries(poolIds);

  // Calculate time remaining
  React.useEffect(() => {
    const interval = setInterval(() => {
      const remaining = Math.max(
        0,
        Math.ceil((draftState.timerEnd - Date.now()) / 1000),
      );
      setTimeLeft(remaining);
    }, 100);

    return () => clearInterval(interval);
  }, [draftState.timerEnd]);

  // Find current picking team
  const currentTeam = draftState.teams.find(
    (t) => t.id === draftState.currentTeamId,
  );
  const isMyTurn = currentTeam?.captainId === currentUserId;
  const totalPicks = draftState.pickOrder.length;
  // 타이머 색상 — 10초 이하 경고, 5초 이하 위험
  const timerColor =
    timeLeft <= 5
      ? "text-accent-danger"
      : timeLeft <= 10
        ? "text-accent-warning"
        : "text-text-primary";

  // 팀당 총 픽 슬롯: pickOrder에서 해당 팀 ID 등장 횟수 (팀장 제외 추가 픽 수)
  const pickSlotsByTeam = (teamId: string) =>
    draftState.pickOrder.filter((id) => id === teamId).length;

  const teamById = new Map(draftState.teams.map((team) => [team.id, team]));
  const canPick = isMyTurn && !disabled;

  const handlePickPlayer = async () => {
    if (selectedPlayer && !disabled && isMyTurn && !isPicking) {
      setIsPicking(true);
      try {
        await onMakePick(selectedPlayer);
      } finally {
        setIsPicking(false);
      }
      setSelectedPlayer(null);
    }
  };

  // ── 팀 카드 ──
  const renderTeamCard = (team: Team) => {
    const isMyTeam =
      team.captainId === currentUserId ||
      team.members.some((m) => m.id === currentUserId);
    const isCurrentTurn = team.id === draftState.currentTeamId;
    const totalSlots = 1 + pickSlotsByTeam(team.id); // 팀장 + 추가 픽 수
    const emptySlots = Math.max(0, totalSlots - team.members.length);

    return (
      <div
        key={team.id}
        className={cn(
          "rounded-xl border bg-bg-secondary overflow-hidden transition-colors",
          isCurrentTurn
            ? "border-accent-primary/60 shadow-[0_0_0_1px] shadow-accent-primary/30"
            : isMyTeam
              ? "border-accent-primary/40"
              : "border-bg-tertiary",
        )}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b border-bg-tertiary"
          style={team.color ? { background: `${team.color}14` } : undefined}
        >
          <div className="flex items-center gap-2 min-w-0">
            {team.color && (
              <span
                className="h-2.5 w-2.5 rounded-full flex-shrink-0"
                style={{ backgroundColor: team.color }}
              />
            )}
            <span className="font-bold text-text-primary truncate">
              {team.name}
            </span>
            {isCurrentTurn ? (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-accent-primary/20 text-accent-primary flex-shrink-0">
                픽 중
              </span>
            ) : isMyTeam ? (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-accent-primary/20 text-accent-primary flex-shrink-0">
                내 팀
              </span>
            ) : null}
          </div>
          <span className="text-xs text-text-secondary flex-shrink-0">
            {team.members.length}/{totalSlots}
          </span>
        </div>
        <div className="p-2.5 space-y-1.5">
          {team.members.map((member) => (
            <div
              key={member.id}
              className="flex items-center justify-between rounded-lg bg-bg-tertiary/50 px-2.5 py-2 cursor-default"
              onMouseEnter={(e) =>
                handlePlayerHover(member.id, e.currentTarget)
              }
              onMouseLeave={scheduleHoverClose}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex w-5 justify-center flex-shrink-0">
                  <PositionIcon
                    position={(member.position ?? "").toUpperCase()}
                  />
                </span>
                <span className="font-medium text-text-primary truncate">
                  {member.username}
                </span>
                {member.id === team.captainId && (
                  <Crown className="h-3.5 w-3.5 text-accent-gold flex-shrink-0" />
                )}
              </div>
              {member.tier && <TierBadge tier={member.tier} size="sm" />}
            </div>
          ))}
          {Array.from({ length: emptySlots }).map((_, i) => (
            <div
              key={`empty-${i}`}
              className="flex items-center rounded-lg border border-dashed border-bg-tertiary px-2.5 py-2 text-sm text-text-muted"
            >
              빈 자리
            </div>
          ))}
        </div>
      </div>
    );
  };

  // ── 선수 풀 — 대기실 세로 카드를 그대로 쓴다 ──
  const renderPool = () => (
    <div className="rounded-xl border border-bg-tertiary bg-bg-secondary p-3">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-bold text-text-primary">
          <Swords className="h-4 w-4 text-accent-primary" />
          선택 가능한 선수
          <span className="font-normal text-text-secondary">
            ({draftState.availablePlayers.length})
          </span>
        </h2>
        <p className="text-xs text-text-secondary">
          {isMyTurn
            ? "카드를 고르면 그 카드에 확정 버튼이 나옵니다."
            : "다른 팀의 픽을 기다리는 중..."}
        </p>
      </div>
      {draftState.availablePlayers.length === 0 ? (
        <div className="py-10 text-center text-text-secondary">
          모든 플레이어가 선택되었습니다
        </div>
      ) : (
        // 폰은 두 줄, 그 위로는 카드 폭 132px 이상으로 들어가는 만큼(1240px 에서 8장)
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(132px,1fr))]">
          {draftState.availablePlayers.map((player) => (
            <PortraitParticipantCard
              key={player.id}
              p={toCardParticipant(player)}
              size="lg"
              isSelf={player.id === currentUserId}
              setHoveredPlayer={(value) =>
                setHoveredPlayer(
                  value ? { userId: value.id, rect: value.rect } : null,
                )
              }
              scheduleHoverClose={scheduleHoverClose}
              cancelHoverClose={cancelHoverClose}
              frameCode={loadouts[player.id]?.CARD_FRAME}
              avatarFrameCode={loadouts[player.id]?.AVATAR_FRAME}
              nameStyleCode={loadouts[player.id]?.NAME_STYLE}
              nameTint={loadouts[player.id]?.nameTint}
              stats={summaries[player.id] ?? null}
              pick={{
                selected: selectedPlayer === player.id,
                canPick,
                confirming: isPicking,
                onSelect: () => setSelectedPlayer(player.id),
                onConfirm: handlePickPlayer,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );

  // ── 팀 — 아래 한 줄로 나란히(팀 수만큼 칸이 나뉜다) ──
  const renderTeams = () => (
    <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]">
      {draftState.teams.map(renderTeamCard)}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* 상단 바 — 타이머 · 지금 차례 · 픽 순서 · (연결 상태·내전 종료) 를 한 줄에 */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-bg-tertiary bg-bg-secondary px-4 py-2">
        <p
          className={cn(
            "flex min-w-[62px] items-baseline gap-1 whitespace-nowrap font-figure font-extrabold tabular-nums",
            timerColor,
          )}
          aria-label="픽 타이머"
        >
          {timeLeft === 0 ? (
            <span className="text-base">자동 픽 중...</span>
          ) : (
            <>
              <span className="text-3xl leading-none">{timeLeft}</span>
              <span className="text-xs font-semibold text-text-secondary">
                초
              </span>
            </>
          )}
        </p>

        <div className="flex min-w-0 flex-1 basis-[200px] flex-wrap items-center gap-x-2.5 gap-y-1">
          {currentTeam && (
            <>
              <span
                aria-hidden
                className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                style={{
                  backgroundColor: currentTeam.color ?? FALLBACK_TEAM_COLOR,
                }}
              />
              <span className="whitespace-nowrap text-[17px] font-bold text-text-primary">
                {currentTeam.name} 차례
              </span>
              {isMyTurn && (
                <span className="whitespace-nowrap rounded bg-accent-active px-1.5 py-0.5 text-[11px] font-bold text-white">
                  내 차례
                </span>
              )}
            </>
          )}
          <span className="whitespace-nowrap text-xs tabular-nums text-text-secondary">
            {Math.min(draftState.currentPickIndex + 1, totalPicks)} /{" "}
            {totalPicks}픽
          </span>
        </div>

        {/* 픽 순서 — 팀 색 점. 지난 픽은 흐리게, 지금 픽만 흰 고리 */}
        <ol aria-label="픽 순서" className="flex flex-wrap items-center gap-1">
          {draftState.pickOrder.map((teamId, index) => {
            const team = teamById.get(teamId);
            const isDone = index < draftState.currentPickIndex;
            const isNow = index === draftState.currentPickIndex;
            return (
              <li
                key={`${teamId}-${index}`}
                aria-label={`${index + 1}번째 픽 ${team?.name ?? ""}${
                  isDone ? " (완료)" : isNow ? " (지금)" : ""
                }`}
                className={cn(
                  "h-[18px] w-[18px] rounded-full",
                  isDone && "opacity-30",
                  isNow &&
                    "ring-2 ring-text-primary ring-offset-2 ring-offset-bg-secondary",
                )}
                style={{ backgroundColor: team?.color ?? FALLBACK_TEAM_COLOR }}
              />
            );
          })}
        </ol>

        {headerRight && (
          <div className="flex items-center gap-2">{headerRight}</div>
        )}
      </div>

      {/* 데스크탑: 선수 풀 위, 팀 아래 */}
      <div className="hidden flex-col gap-3 lg:flex">
        {renderPool()}
        {renderTeams()}
      </div>

      {/* 모바일: 탭 (매물 / 팀) */}
      <div className="lg:hidden">
        <div className="grid grid-cols-2 gap-1.5 mb-3 rounded-lg bg-bg-tertiary/50 p-1">
          {(
            [
              ["pool", "매물"],
              ["teams", "팀"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setMobileTab(key)}
              className={cn(
                "py-2 rounded-md text-sm font-semibold transition-colors flex items-center justify-center gap-1.5",
                mobileTab === key
                  ? "bg-accent-primary text-accent-on"
                  : "text-text-secondary",
              )}
            >
              {key === "pool" ? (
                <Swords className="h-4 w-4" />
              ) : (
                <Users className="h-4 w-4" />
              )}
              {label}
            </button>
          ))}
        </div>
        {mobileTab === "pool" ? renderPool() : renderTeams()}
      </div>

      {hoveredPlayer && (
        <PlayerHoverCard
          userId={hoveredPlayer.userId}
          anchorRect={hoveredPlayer.rect}
          onOpenProfile={(uid) => {
            setProfileUserId(uid);
            setHoveredPlayer(null);
          }}
          onMouseEnter={cancelHoverClose}
          onMouseLeave={scheduleHoverClose}
        />
      )}
      <PlayerProfileModal
        userId={profileUserId}
        onClose={() => setProfileUserId(null)}
      />
    </div>
  );
}
