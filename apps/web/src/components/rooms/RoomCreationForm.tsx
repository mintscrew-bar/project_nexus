"use client";

import { useState } from "react";
import { useRoomStore } from "@/stores/room-store";
import { useRouter } from "next/navigation";
import {
  Users,
  Lock,
  Unlock,
  Gavel,
  ListOrdered,
  GitBranch,
  AlertTriangle,
  Server,
  Scale,
  ArrowLeftRight,
  Eye,
  EyeOff,
  DoorOpen,
  Coins,
  Scissors,
  Radio,
  Check,
} from "lucide-react";
import Link from "next/link";
import { discordApi, userApi } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { SeriesPresetSelector } from "./SeriesPresetSelector";
import { Switch } from "@/components/ui/Switch";
import { teamModeGuides, TeamModeHelp, type TeamMode } from "./TeamModeHelp";
import {
  DEFAULT_SERIES_PRESET,
  GAMES,
  normalizeSeriesPreset,
  type SeriesPreset,
} from "@nexus/types";
import type { GameTitle } from "@nexus/types";
import { roomSizeOptions } from "@/lib/room-size-options";
import { useGamePrefix } from "@/hooks/useCurrentGame";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";

interface RoomCreationFormProps {
  gameTitle?: GameTitle;
  /** 처음 골라져 있을 팀 구성 방식 — 없으면 경매 */
  initialTeamMode?: TeamMode;
  onCancel: () => void;
  onRoomCreated?: (roomId: string) => void;
}

type DiscordGuildOption = {
  guildId: string;
  guildName: string | null;
  status: "PENDING" | "ACTIVE" | "DISABLED";
};

/**
 * 팀 구성 모드 목록.
 *
 * 설명 문안이 게임마다 다르다. 모듈 상수로 두지 않고 게임별 문안을 받아 만든다.
 */
const buildTeamModes = (
  guides: Record<TeamMode, { summary: string }>,
): {
  value: TeamMode;
  label: string;
  description: string;
  icon: React.ReactNode;
}[] => [
  {
    value: "AUCTION",
    label: "경매 드래프트",
    description: guides.AUCTION.summary,
    icon: <Gavel className="w-5 h-5" />,
  },
  {
    value: "SNAKE_DRAFT",
    label: "스네이크 드래프트",
    description: guides.SNAKE_DRAFT.summary,
    icon: <ListOrdered className="w-5 h-5" />,
  },
  {
    value: "AUTO_BALANCE",
    label: "자동 밸런스",
    description: guides.AUTO_BALANCE.summary,
    icon: <Scale className="w-5 h-5" />,
  },
  {
    value: "MANUAL_TEAM",
    label: "자유 팀 선택",
    description: guides.MANUAL_TEAM.summary,
    icon: <ArrowLeftRight className="w-5 h-5" />,
  },
];

/** 방 만들기 세 단계 — 한 화면에 할 일 하나 */
const STEPS = ["기본", "팀 구성", "세부 설정"] as const;
const LAST_STEP = STEPS.length - 1;

/** 방식마다 다른 시작 조건(서버 검증과 같은 값 — room.service startGame, auction·snake-draft 시작 조건) */
const START_CONDITION: Record<TeamMode, string> = {
  AUCTION: "최소 4명이면 정원이 덜 차도 시작할 수 있습니다.",
  SNAKE_DRAFT: "최소 10명이면 정원이 덜 차도 시작할 수 있습니다.",
  AUTO_BALANCE: "정원이 모두 차야 시작할 수 있습니다.",
  MANUAL_TEAM: "정원이 모두 차고 팀마다 5명씩 맞아야 시작할 수 있습니다.",
};

/** 고르는 칸(인원·방식·방장)의 공통 모양 */
const pickClass = (selected: boolean) =>
  cn(
    "rounded-lg border-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary",
    selected
      ? "border-accent-primary bg-accent-primary/10"
      : "border-bg-tertiary bg-bg-tertiary/50 hover:border-bg-elevated",
  );

const fieldLabel = "mb-2 block text-sm font-semibold text-text-primary";

/** 켜고 끄는 옵션 한 칸 */
function OptionToggle({
  id,
  icon,
  title,
  description,
  checked,
  onChange,
  children,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg bg-bg-tertiary/50 px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {icon}
          <div className="min-w-0">
            <div
              id={id}
              className="whitespace-nowrap font-medium text-text-primary"
            >
              {title}
            </div>
            <div className="text-xs text-text-secondary">{description}</div>
          </div>
        </div>
        <Switch
          checked={checked}
          onCheckedChange={onChange}
          aria-labelledby={id}
        />
      </div>
      {children}
    </div>
  );
}

export function RoomCreationForm({
  gameTitle = "LOL",
  initialTeamMode,
  onCancel,
  onRoomCreated,
}: RoomCreationFormProps) {
  const router = useRouter();
  const gamePrefix = useGamePrefix();
  const { createRoom, isLoading, error } = useRoomStore();
  const { user, isAuthenticated, isLoading: authLoading } = useAuthStore();
  const [name, setName] = useState("");
  const game = GAMES[gameTitle];
  // 팀 구성 설명은 게임마다 다르다. 방을 만들 게임 기준으로 고른다 —
  // 이 폼은 경로가 아니라 고른 게임을 따라간다.
  const TEAM_MODES = buildTeamModes(teamModeGuides(gameTitle));
  const playerOptions = roomSizeOptions(gameTitle);
  const [maxParticipants, setMaxParticipants] = useState(
    game.roomSizes[0] ?? 10,
  );
  const [teamMode, setTeamMode] = useState<TeamMode>(
    initialTeamMode ?? "AUCTION",
  );
  const [isPrivate, setIsPrivate] = useState(false);
  const [password, setPassword] = useState("");
  const [allowSpectators, setAllowSpectators] = useState(true);
  // 기본은 꺼짐 — 방장이 나가면 지금처럼 다음 참가자에게 방장을 넘긴다.
  const [closeOnHostLeave, setCloseOnHostLeave] = useState(false);
  // 진영 결정 방식 — 끄면 가위바위보, 켜면 방장·운영자가 동전을 던진다(롤 방에서만)
  const [coinFlipSide, setCoinFlipSide] = useState(false);
  // 스트리머 모드 — 켜면 경기 승패를 방장(스트리머)만 보고한다
  const [streamerMode, setStreamerMode] = useState(false);
  const [hostAsSpectator, setHostAsSpectator] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // 지금 보는 단계(0 기본 · 1 팀 구성 · 2 세부 설정)
  const [step, setStep] = useState(0);
  const [selectedDiscordGuildId, setSelectedDiscordGuildId] = useState("");

  // 경매 설정
  const [startingPoints, setStartingPoints] = useState(1000);
  const [minBidIncrement, setMinBidIncrement] = useState(50);
  const [bidTimeLimit, setBidTimeLimit] = useState(30);

  // 스네이크 드래프트 설정
  const [pickTimeLimit, setPickTimeLimit] = useState(60);
  const [captainSelection, setCaptainSelection] = useState<
    "RANDOM" | "TIER" | "MANUAL" | "VOLUNTEER"
  >("RANDOM");
  const [auctionCaptainSelection, setAuctionCaptainSelection] = useState<
    "TIER" | "MANUAL" | "VOLUNTEER"
  >("TIER");

  // 브래킷 포맷 (4/8팀 전용)
  const [useDoubleElim, setUseDoubleElim] = useState(false);
  // 다전제 프리셋. 방 크기를 바꾸면 팀 수가 달라져 이전 선택이 무효일 수 있다.
  const [seriesPreset, setSeriesPreset] = useState<SeriesPreset>(
    DEFAULT_SERIES_PRESET,
  );

  // 내 디스코드 연동 서버 목록 — 로그인했을 때만 React Query 로 받는다(예전엔 효과에서
  // setIsLoadingGuilds·setDiscordGuilds — react-hooks/set-state-in-effect).
  const guildsEnabled = !authLoading && isAuthenticated && !!user;
  const guildsQuery = useQuery<DiscordGuildOption[]>({
    queryKey: ["discord", "my-guild-links", user?.id],
    enabled: guildsEnabled,
    queryFn: async () =>
      (await discordApi.getMyGuildLinks()).guilds.filter(
        (guild) => guild.status === "ACTIVE",
      ),
  });
  const discordGuilds = guildsEnabled ? (guildsQuery.data ?? []) : [];
  const isLoadingGuilds = guildsEnabled && guildsQuery.isLoading;
  const guildLoadError =
    guildsEnabled && guildsQuery.isError
      ? "연동 서버 목록을 불러오지 못했습니다. 넥서스 서버로는 생성할 수 있습니다."
      : null;

  // 채널 인증을 마친 스트리머에게만 「스트리머 모드」 토글을 보여 준다.
  // 서버도 같은 조건으로 막으므로(room.service createRoom) 여기는 노출만 가린다.
  const streamerQuery = useQuery({
    queryKey: ["room-create", "my-streamer-verified", user?.id],
    enabled: guildsEnabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async () =>
      (await userApi.getStreamerProfiles()).some(
        (profile) => profile.isActive !== false && !!profile.verifiedAt,
      ),
  });
  // 승패 버튼은 롤 대진표에만 있어서 롤 방에서만 보여 준다
  const canUseStreamerMode =
    guildsEnabled && streamerQuery.data === true && gameTitle === "LOL";

  // 인원(=팀 수)이 바뀌면 고를 수 있는 프리셋 목록도 갈아끼워진다.
  // 이전 선택이 새 팀 수에서 유효하지 않으면 단판으로 되돌린다.
  const handleParticipantChange = (value: number) => {
    setMaxParticipants(value);
    const nextTeams = playerOptions.find((o) => o.value === value)?.teams ?? 0;
    setSeriesPreset(normalizeSeriesPreset(seriesPreset, nextTeams));
  };

  // 단계마다 넘어갈 조건 — 차야 「다음」·「방 만들기」에 불이 들어온다
  const nameReady = name.trim().length > 0;
  const passwordReady = !isPrivate || password.length >= 4;
  const stepReady = step === 0 ? nameReady : step === 2 ? passwordReady : true;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // 마지막 단계가 아니면 제출(엔터 포함)은 다음 단계로 넘어가는 것이다
    if (step < LAST_STEP) {
      if (stepReady) setStep(step + 1);
      return;
    }

    if (!name.trim()) {
      setErrorMessage("방 제목을 입력해주세요");
      setStep(0);
      return;
    }

    const selectedOption = playerOptions.find(
      (opt) => opt.value === maxParticipants,
    );
    const roomData = {
      name: name.trim(),
      gameTitle,
      maxParticipants,
      teamMode: teamMode,
      password: isPrivate ? password : undefined,
      allowSpectators: allowSpectators,
      closeOnHostLeave,
      coinFlipSide: gameTitle === "LOL" && coinFlipSide,
      streamerMode: canUseStreamerMode && streamerMode,
      hostAsSpectator,
      discordGuildId: selectedDiscordGuildId || undefined,
      // Auction settings
      startingPoints,
      minBidIncrement,
      bidTimeLimit,
      // Snake draft settings
      pickTimeLimit,
      captainSelection:
        teamMode === "AUCTION" ? auctionCaptainSelection : captainSelection,
      // Bracket format
      bracketFormat:
        selectedOption?.supportsDE && useDoubleElim
          ? "DOUBLE_ELIMINATION"
          : "SINGLE_ELIMINATION",
      // 더블 일리미네이션은 아직 다전제를 지원하지 않는다 (서버도 단판으로 강제).
      seriesPreset:
        selectedOption?.supportsDE && useDoubleElim
          ? DEFAULT_SERIES_PRESET
          : seriesPreset,
    };

    const newRoom = await createRoom(roomData);
    if (newRoom) {
      if (onRoomCreated) {
        onRoomCreated(newRoom.id);
      } else {
        router.push(`/${game.slug}/tournaments/${newRoom.id}/lobby`);
      }
    } else {
      setErrorMessage(error || "방 생성에 실패했습니다");
    }
  };

  const selectedPlayerOption = playerOptions.find(
    (opt) => opt.value === maxParticipants,
  );
  const selectedDiscordServerLabel = selectedDiscordGuildId
    ? discordGuilds.find((guild) => guild.guildId === selectedDiscordGuildId)
        ?.guildName || "연동 Discord 서버"
    : "넥서스 서버";

  const usesDoubleElim = !!selectedPlayerOption?.supportsDE && useDoubleElim;
  const modeLabel = TEAM_MODES.find((m) => m.value === teamMode)?.label;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col">
      {/*
        세 단계로 나눈다(2026-12-17 사용자 결정) — 기본 → 팀 구성 → 세부 설정.
        예전에는 좌우 두 칸에 전부 펴서 창이 화면 두 배 길이였고(보이는 높이 731px 에 내용 1,299px),
        아래 버튼 줄 밑으로 내용이 비쳤다. 처음 여는 사람용 말풍선 안내(RoomCreationTour)는
        단계 나눔과 칸마다의 설명이 대신한다.
      */}
      <ol className="flex items-center gap-2 sm:gap-3">
        {STEPS.map((label, i) => {
          const done = i < step;
          const current = i === step;
          // 지나온 단계는 언제든, 앞 단계는 방 제목이 있을 때만 건너뛸 수 있다
          const reachable = i <= step || nameReady;
          return (
            <li
              key={label}
              className={cn(
                "flex items-center gap-2 sm:gap-3",
                i < LAST_STEP && "flex-1",
              )}
            >
              <button
                type="button"
                onClick={() => reachable && setStep(i)}
                disabled={!reachable}
                aria-current={current ? "step" : undefined}
                className="flex items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary disabled:cursor-not-allowed"
              >
                <span
                  className={cn(
                    "grid h-7 w-7 flex-none place-items-center rounded-full text-xs font-bold transition-colors",
                    current
                      ? "bg-accent-primary text-accent-on"
                      : done
                        ? "bg-accent-primary/20 text-accent-primary"
                        : "bg-bg-tertiary text-text-tertiary",
                  )}
                >
                  {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span
                  className={cn(
                    "whitespace-nowrap text-sm font-bold",
                    current
                      ? "text-text-primary"
                      : done
                        ? "text-text-secondary"
                        : "text-text-tertiary",
                  )}
                >
                  {label}
                </span>
              </button>
              {i < LAST_STEP && (
                <span
                  aria-hidden
                  className={cn(
                    "h-px flex-1",
                    done ? "bg-accent-primary/50" : "bg-bg-tertiary",
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>

      {/* 단계가 바뀌어도 창 높이가 출렁이지 않게 최소 높이를 둔다 */}
      <div className="mt-5 space-y-6 pb-5 sm:min-h-[472px]">
        {step === 0 && (
          <>
            <h3 className="text-lg font-extrabold text-text-primary">
              어떤 방을 열까요?
            </h3>

            <div>
              <label htmlFor="name" className={fieldLabel}>
                방 제목 <span className="text-accent-danger">*</span>
              </label>
              <input
                type="text"
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 다이아+ 경매 내전, 즐겜팟 모집"
                className="w-full input"
                maxLength={50}
                required
              />
              <p className="mt-1 text-xs text-text-tertiary">
                내전 목록과 Discord 카테고리에 같은 제목으로 표시됩니다.{" "}
                {name.length}/50자
              </p>
            </div>

            <div>
              <span className={fieldLabel}>
                <Users className="mr-2 inline h-4 w-4" />
                참가 인원
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {playerOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => handleParticipantChange(option.value)}
                    aria-pressed={maxParticipants === option.value}
                    className={cn(
                      pickClass(maxParticipants === option.value),
                      "px-3 py-2.5",
                    )}
                  >
                    <div className="whitespace-nowrap font-bold text-text-primary">
                      {option.label}
                    </div>
                    <div className="whitespace-nowrap text-xs text-text-secondary">
                      {option.description}
                    </div>
                    <div className="mt-0.5 whitespace-nowrap text-xs text-accent-primary">
                      {option.format}
                    </div>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs leading-5 text-text-tertiary">
                선수로 참가하는 인원만 셉니다. 운영자 방장과 관전자는 정원에서
                빠집니다.
              </p>
            </div>

            <div className="grid gap-6 sm:grid-cols-2">
              {/* 방장 권한과 선수 참가 여부는 별개다. 중계·대회 운영자는 선수 슬롯을 차지하지 않는다. */}
              <div>
                <span className={fieldLabel}>방장 참여 방식</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setHostAsSpectator(false)}
                    aria-pressed={!hostAsSpectator}
                    className={cn(pickClass(!hostAsSpectator), "px-3 py-2.5")}
                  >
                    <span className="flex items-center gap-1.5 whitespace-nowrap font-bold text-text-primary">
                      <Users className="h-4 w-4 text-accent-primary" />
                      선수로 참가
                    </span>
                    <span className="mt-0.5 block text-xs leading-5 text-text-secondary">
                      정원과 팀 편성에 들어갑니다
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHostAsSpectator(true)}
                    aria-pressed={hostAsSpectator}
                    className={cn(pickClass(hostAsSpectator), "px-3 py-2.5")}
                  >
                    <span className="flex items-center gap-1.5 whitespace-nowrap font-bold text-text-primary">
                      <Eye className="h-4 w-4 text-accent-primary" />
                      운영자로 진행
                    </span>
                    <span className="mt-0.5 block text-xs leading-5 text-text-secondary">
                      선수 자리 없이 운영만 합니다
                    </span>
                  </button>
                </div>
                {hostAsSpectator && (
                  <p className="mt-2 text-xs text-accent-primary">
                    게임 계정 없이도 만들 수 있고, 시작·편성·결과 입력 권한은
                    그대로입니다.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="discordGuildId" className={fieldLabel}>
                  <Server className="mr-2 inline h-4 w-4" />
                  Discord 서버
                </label>
                <select
                  id="discordGuildId"
                  value={selectedDiscordGuildId}
                  onChange={(e) => setSelectedDiscordGuildId(e.target.value)}
                  className="w-full input"
                  disabled={isLoadingGuilds}
                >
                  <option value="">넥서스 서버</option>
                  {discordGuilds.map((guild) => (
                    <option key={guild.guildId} value={guild.guildId}>
                      {guild.guildName || `Discord 서버 (${guild.guildId})`}
                    </option>
                  ))}
                </select>
                {isLoadingGuilds ? (
                  <p className="mt-1 text-xs text-text-tertiary">
                    연동 서버 목록을 불러오는 중입니다.
                  </p>
                ) : guildLoadError ? (
                  <p className="mt-1 text-xs text-accent-danger">
                    {guildLoadError}
                  </p>
                ) : (
                  <p className="mt-2 text-xs leading-5 text-text-tertiary">
                    이 서버에 방 제목으로 대기실·팀 음성 채널이 생깁니다.
                    참가자는{" "}
                    <strong className="text-text-secondary">
                      대기실 음성에 들어와야 시작
                    </strong>
                    할 수 있고, 서버는 만든 뒤 바꿀 수 없습니다.
                  </p>
                )}
              </div>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h3 className="text-lg font-extrabold text-text-primary">
              팀을 어떻게 짤까요?
            </h3>

            <div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {TEAM_MODES.filter((mode) =>
                  game.teamModes.includes(mode.value),
                ).map((mode) => {
                  const selected = teamMode === mode.value;
                  return (
                    <div
                      key={mode.value}
                      className={cn(
                        pickClass(selected),
                        "flex items-start gap-1 p-1.5",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setTeamMode(mode.value)}
                        aria-pressed={selected}
                        className="flex min-w-0 flex-1 items-start gap-3 rounded-md p-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary"
                      >
                        <span
                          className={cn(
                            "grid h-9 w-9 flex-none place-items-center rounded-lg",
                            selected
                              ? "bg-accent-primary text-accent-on"
                              : "bg-bg-elevated text-text-secondary",
                          )}
                        >
                          {mode.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-bold text-text-primary">
                            {mode.label}
                          </span>
                          <span className="mt-0.5 block break-keep text-sm leading-5 text-text-secondary">
                            {mode.description}
                          </span>
                        </span>
                      </button>
                      <TeamModeHelp mode={mode.value} />
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-text-tertiary">
                {modeLabel}: {START_CONDITION[teamMode]}
              </p>
            </div>

            {/* 더블 일리미네이션 옵션 (4/8팀 전용) */}
            {selectedPlayerOption?.supportsDE && (
              <OptionToggle
                id="double-elimination-label"
                icon={
                  <GitBranch className="h-5 w-5 shrink-0 text-accent-primary" />
                }
                title="더블 일리미네이션"
                description="진 팀도 패자조에서 한 번 더 싸웁니다 (경기 수가 늘어납니다)"
                checked={useDoubleElim}
                onChange={setUseDoubleElim}
              >
                {useDoubleElim && (
                  <p className="mt-2 text-xs text-accent-primary">
                    {selectedPlayerOption.teams === 4
                      ? "4팀: 승자조 3경기 + 패자조 2경기 + 그랜드파이널 1경기 = 6경기. 다전제 없이 단판으로 진행합니다."
                      : "8팀: 승자조 7경기 + 패자조 6경기 + 그랜드파이널 1경기 = 14경기. 다전제 없이 단판으로 진행합니다."}
                  </p>
                )}
              </OptionToggle>
            )}

            {/* 다전제 프리셋 — 더블 일리미네이션은 아직 단판만 지원한다 */}
            {gameTitle === "LOL" && !usesDoubleElim && (
              <SeriesPresetSelector
                teamCount={selectedPlayerOption?.teams ?? 0}
                value={seriesPreset}
                onChange={setSeriesPreset}
                wide
              />
            )}
          </>
        )}

        {step === 2 && (
          <>
            <h3 className="text-lg font-extrabold text-text-primary">
              세부 설정을 확인해 주세요
            </h3>

            {/* 경매 드래프트 상세 설정 */}
            {teamMode === "AUCTION" && (
              <div>
                <span className={fieldLabel}>경매 설정</span>
                <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
                  <div>
                    <label
                      htmlFor="startingPoints"
                      className="mb-1 block text-xs text-text-secondary"
                    >
                      시작 포인트
                    </label>
                    <select
                      id="startingPoints"
                      value={startingPoints}
                      onChange={(e) =>
                        setStartingPoints(Number(e.target.value))
                      }
                      className="w-full input text-sm"
                    >
                      <option value={500}>500 포인트</option>
                      <option value={1000}>1,000 포인트</option>
                      <option value={1500}>1,500 포인트</option>
                      <option value={2000}>2,000 포인트</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="minBidIncrement"
                      className="mb-1 block text-xs text-text-secondary"
                    >
                      최소 입찰 단위
                    </label>
                    <select
                      id="minBidIncrement"
                      value={minBidIncrement}
                      onChange={(e) =>
                        setMinBidIncrement(Number(e.target.value))
                      }
                      className="w-full input text-sm"
                    >
                      <option value={10}>10 포인트</option>
                      <option value={25}>25 포인트</option>
                      <option value={50}>50 포인트</option>
                      <option value={100}>100 포인트</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="bidTimeLimit"
                      className="mb-1 block text-xs text-text-secondary"
                    >
                      입찰 제한 시간
                    </label>
                    <select
                      id="bidTimeLimit"
                      value={bidTimeLimit}
                      onChange={(e) => setBidTimeLimit(Number(e.target.value))}
                      className="w-full input text-sm"
                    >
                      <option value={15}>15초</option>
                      <option value={30}>30초</option>
                      <option value={45}>45초</option>
                      <option value={60}>60초</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="auctionCaptainSelection"
                      className="mb-1 block text-xs text-text-secondary"
                    >
                      팀장 선정
                    </label>
                    <select
                      id="auctionCaptainSelection"
                      value={auctionCaptainSelection}
                      onChange={(e) =>
                        setAuctionCaptainSelection(
                          e.target.value as "TIER" | "MANUAL" | "VOLUNTEER",
                        )
                      }
                      className="w-full input text-sm"
                    >
                      <option value="TIER">자동 (점수 상위)</option>
                      <option value="MANUAL">방장 직접 지명</option>
                      <option value="VOLUNTEER">자원 모집</option>
                    </select>
                  </div>
                </div>
                <p className="mt-2 text-xs leading-5 text-text-tertiary">
                  시작 포인트는 팀장마다 선수 영입에 쓸 전체 예산입니다. 입찰이
                  들어오면 마감이 10초씩 늘어나고, 지금 시점 기준 최대 30초까지
                  늘어납니다.{" "}
                  {auctionCaptainSelection === "TIER" &&
                    "팀장은 고도화 점수 상위 순으로 자동 선정합니다."}
                  {auctionCaptainSelection === "MANUAL" &&
                    "경매 시작 전 방장이 참가자 중 팀장을 직접 지명합니다."}
                  {auctionCaptainSelection === "VOLUNTEER" &&
                    "경매 시작 때 30초 동안 팀장 자원자를 모집하고(방장이 일찍 마감 가능), 모자라면 점수 순으로 채웁니다."}
                </p>
              </div>
            )}

            {/* 스네이크 드래프트 상세 설정 */}
            {teamMode === "SNAKE_DRAFT" && (
              <div>
                <span className={fieldLabel}>스네이크 드래프트 설정</span>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="captainSelection"
                      className="mb-1 block text-xs text-text-secondary"
                    >
                      팀장 선정
                    </label>
                    <select
                      id="captainSelection"
                      value={captainSelection}
                      onChange={(e) =>
                        setCaptainSelection(
                          e.target.value as
                            "RANDOM" | "TIER" | "MANUAL" | "VOLUNTEER",
                        )
                      }
                      className="w-full input text-sm"
                    >
                      <option value="RANDOM">랜덤 선정</option>
                      <option value="TIER">고도화 점수 기준 (상위 N명)</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="pickTimeLimit"
                      className="mb-1 block text-xs text-text-secondary"
                    >
                      픽 제한 시간
                    </label>
                    <select
                      id="pickTimeLimit"
                      value={pickTimeLimit}
                      onChange={(e) => setPickTimeLimit(Number(e.target.value))}
                      className="w-full input text-sm"
                    >
                      <option value={30}>30초</option>
                      <option value={45}>45초</option>
                      <option value={60}>60초</option>
                      <option value={90}>90초</option>
                    </select>
                  </div>
                </div>
                <p className="mt-2 text-xs leading-5 text-text-tertiary">
                  픽 제한 시간은 팀장이 한 명을 지명할 수 있는 시간입니다.
                  시간이 끝나면 그 순서는 서버가 처리합니다.
                </p>
              </div>
            )}

            <div>
              <span className={fieldLabel}>입장과 운영</span>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <OptionToggle
                  id="private-room-label"
                  icon={
                    isPrivate ? (
                      <Lock className="h-5 w-5 shrink-0 text-accent-gold" />
                    ) : (
                      <Unlock className="h-5 w-5 shrink-0 text-text-secondary" />
                    )
                  }
                  title="비공개 방"
                  description="비밀번호를 아는 사람만 들어옵니다"
                  checked={isPrivate}
                  onChange={setIsPrivate}
                >
                  {isPrivate && (
                    <div className="mt-3">
                      <label
                        htmlFor="password"
                        className="mb-1 block text-xs text-text-secondary"
                      >
                        비밀번호 (4자 이상)
                      </label>
                      <input
                        type="password"
                        id="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="비밀번호를 입력하세요"
                        className="w-full input"
                        required={isPrivate}
                        minLength={4}
                      />
                    </div>
                  )}
                </OptionToggle>
                <OptionToggle
                  id="allow-spectators-label"
                  icon={
                    allowSpectators ? (
                      <Eye className="h-5 w-5 shrink-0 text-accent-success" />
                    ) : (
                      <EyeOff className="h-5 w-5 shrink-0 text-text-secondary" />
                    )
                  }
                  title="관전 허용"
                  description="정원과 별도로 관전자가 들어옵니다"
                  checked={allowSpectators}
                  onChange={setAllowSpectators}
                />
                <OptionToggle
                  id="close-on-host-leave-label"
                  icon={
                    <DoorOpen
                      className={cn(
                        "h-5 w-5 shrink-0",
                        closeOnHostLeave
                          ? "text-accent-warning"
                          : "text-text-secondary",
                      )}
                    />
                  }
                  title="방장 퇴장 시 해산"
                  description="대기실에서 방장이 나가면 방이 사라집니다"
                  checked={closeOnHostLeave}
                  onChange={setCloseOnHostLeave}
                />
                {/* 진영 결정 방식 — 진영이 있는 롤 방에서만 보인다.
                    켜고 끄는 스위치가 아니라 둘 중 하나를 고르는 칸이다(사용자 결정 2026-12-30). */}
                {gameTitle === "LOL" && (
                  <div className="sm:col-span-2">
                    <span className={fieldLabel}>진영 결정 방식</span>
                    <div
                      className="grid grid-cols-2 gap-2"
                      role="group"
                      aria-label="진영 결정 방식"
                    >
                      <button
                        type="button"
                        onClick={() => setCoinFlipSide(false)}
                        aria-pressed={!coinFlipSide}
                        className={cn(pickClass(!coinFlipSide), "px-3 py-2.5")}
                      >
                        <span className="flex items-center gap-1.5 whitespace-nowrap font-bold text-text-primary">
                          <Scissors className="h-4 w-4 text-accent-primary" />
                          가위바위보
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-text-secondary">
                          팀장끼리 겨뤄 이긴 쪽이 고릅니다
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCoinFlipSide(true)}
                        aria-pressed={coinFlipSide}
                        className={cn(pickClass(coinFlipSide), "px-3 py-2.5")}
                      >
                        <span className="flex items-center gap-1.5 whitespace-nowrap font-bold text-text-primary">
                          <Coins className="h-4 w-4 text-accent-gold" />
                          동전 던지기
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-text-secondary">
                          방장이 던져 바로 정합니다
                        </span>
                      </button>
                    </div>
                  </div>
                )}
                {/* 스트리머 모드 — 인증된 스트리머의 롤 방에서만 보인다 */}
                {canUseStreamerMode && (
                  <OptionToggle
                    id="streamer-mode-label"
                    icon={
                      <Radio
                        className={cn(
                          "h-5 w-5 shrink-0",
                          streamerMode
                            ? "text-accent-primary"
                            : "text-text-secondary",
                        )}
                      />
                    }
                    title="스트리머 모드"
                    description="경기 승패는 방장만 입력할 수 있습니다"
                    checked={streamerMode}
                    onChange={setStreamerMode}
                  />
                )}
              </div>
            </div>

            {/* 요약 — 만들기 전에 한 번 더 본다 */}
            <div className="rounded-lg bg-accent-primary/[0.07] px-4 py-3 text-sm leading-6 text-text-secondary">
              <span className="font-semibold text-text-primary">
                {name.trim() || "방 제목 없음"}
              </span>
              {", "}
              <span className="font-semibold text-text-primary">
                {selectedPlayerOption?.label}
              </span>{" "}
              {selectedPlayerOption?.description}
              {", "}
              <span className="font-semibold text-text-primary">
                {modeLabel}
              </span>
              {selectedPlayerOption?.supportsDE &&
                (useDoubleElim ? ", 더블 일리미네이션" : ", 싱글 일리미네이션")}
              {", "}
              <span
                className={
                  isPrivate ? "text-accent-gold" : "text-accent-success"
                }
              >
                {isPrivate ? "비공개" : "공개"}
              </span>
              {allowSpectators ? ", 관전 허용" : ", 관전 비허용"}
              {closeOnHostLeave && ", 방장 퇴장 시 해산"}
              {gameTitle === "LOL" && coinFlipSide && ", 동전으로 진영 결정"}
              {canUseStreamerMode && streamerMode && ", 스트리머 모드"}
              {hostAsSpectator ? ", 운영자 방장" : ", 선수 방장"}
              {", "}
              <span className="font-semibold text-text-primary">
                {selectedDiscordServerLabel}
              </span>
            </div>
          </>
        )}

        {/* 에러 메시지 (계정 연동 에러 시 안내 링크 포함) */}
        {errorMessage &&
          (() => {
            const isDiscordError = errorMessage.includes("DISCORD_NOT_LINKED");
            const isRiotError = errorMessage.includes("RIOT_NOT_LINKED");
            const displayMessage = errorMessage.includes("::")
              ? errorMessage.split("::")[1]
              : errorMessage;

            return (
              <div className="rounded-lg bg-accent-danger/10 p-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-accent-danger" />
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-accent-danger">
                      {displayMessage}
                    </p>
                    {/* 계정 연동 페이지로 안내 */}
                    {isDiscordError && (
                      <Link
                        href="/settings"
                        className="inline-block text-sm text-accent-primary hover:underline"
                      >
                        설정 페이지에서 Discord 연동하기
                      </Link>
                    )}
                    {isRiotError && (
                      <Link
                        href="/settings/game-accounts/lol"
                        className="inline-block text-sm text-accent-primary hover:underline"
                      >
                        Riot 계정 연동하기
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
      </div>

      {/*
        버튼 줄 — 창 아래에 붙는다. 창 본문(스크롤 칸)은 안쪽 여백이 16px 라, bottom-0 으로 붙이면
        그 여백만큼 버튼 줄 밑으로 내용이 비쳤다. 여백만큼 더 내려 붙이고(-bottom-4) 바탕을 불투명하게 둔다.
      */}
      <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 flex items-center gap-3 border-t border-bg-tertiary bg-bg-secondary px-4 py-4">
        <button
          type="button"
          onClick={step === 0 ? onCancel : () => setStep(step - 1)}
          className="whitespace-nowrap rounded-lg bg-bg-tertiary px-5 py-2.5 font-semibold text-text-primary transition-colors hover:bg-bg-elevated"
          disabled={isLoading}
        >
          {step === 0 ? "취소" : "이전"}
        </button>
        {/* 지금까지 고른 것 — 폰에서는 자리가 없어 뺀다 */}
        <p className="hidden min-w-0 flex-1 truncate text-sm text-text-secondary sm:block">
          {step === LAST_STEP ? null : nameReady ? (
            <>
              <span className="font-semibold text-text-primary">
                {name.trim()}
              </span>
              {", "}
              {selectedPlayerOption?.label} {selectedPlayerOption?.description}
              {step > 0 && `, ${modeLabel}`}
            </>
          ) : (
            "방 제목을 적으면 다음으로 넘어갈 수 있습니다"
          )}
        </p>
        <button
          type="submit"
          className="ml-auto flex items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-accent-primary px-6 py-2.5 font-semibold text-accent-on transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
          disabled={isLoading || !stepReady}
        >
          {step < LAST_STEP ? (
            "다음"
          ) : isLoading ? (
            <>
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              만드는 중...
            </>
          ) : (
            "방 만들기"
          )}
        </button>
      </div>
    </form>
  );
}
