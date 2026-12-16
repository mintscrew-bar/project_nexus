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
  Trophy,
  Info,
  GitBranch,
  AlertTriangle,
  Server,
  Scale,
  ArrowLeftRight,
  Eye,
  EyeOff,
  DoorOpen,
  Radio,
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
import { RoomCreationTour } from "@/components/onboarding/RoomCreationTour";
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
  // 스트리머 모드 — 켜면 경기 승패를 방장(스트리머)만 보고한다
  const [streamerMode, setStreamerMode] = useState(false);
  const [hostAsSpectator, setHostAsSpectator] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!name.trim()) {
      setErrorMessage("방 제목을 입력해주세요");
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

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* 처음 여는 사람에게 항목별 안내. 아래 data-tour 표시가 대상이다. */}
      <RoomCreationTour gameTitle={gameTitle} />
      {/*
        데스크톱에서는 좌우로 편다.

        설정이 늘면서 한 줄로 세우면 모달이 끝없이 길어져, 아래쪽 팀 편성
        설정을 보려면 위쪽 정원 설정이 화면 밖으로 나간다. 왼쪽은 "무슨
        방인가"(제목·플랫폼·모드·정원), 오른쪽은 "팀을 어떻게 짜는가"로
        나눈다. 모바일은 그대로 한 줄이다 — 좁은 화면에서 두 칸으로 쪼개면
        칸마다 글자가 접힌다.
      */}
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="space-y-6">
          {/* 기본 정보 */}
          <div className="space-y-4">
            <div data-tour="room-create-name">
              <label
                htmlFor="name"
                className="block text-text-primary text-sm font-semibold mb-2"
              >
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
              <p className="text-text-tertiary text-xs mt-1">
                내전 목록과 Discord 카테고리에 같은 제목으로 표시됩니다. ·{" "}
                {name.length}/50자
              </p>
            </div>
          </div>

          {/* Discord 서버 선택 */}
          <div data-tour="room-create-discord">
            <label
              htmlFor="discordGuildId"
              className="block text-text-primary text-sm font-semibold mb-2"
            >
              <Server className="w-4 h-4 inline mr-2" />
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
              <p className="text-text-tertiary text-xs mt-1">
                연동 서버 목록을 불러오는 중입니다.
              </p>
            ) : guildLoadError ? (
              <p className="text-accent-danger text-xs mt-1">
                {guildLoadError}
              </p>
            ) : (
              <div className="mt-2 rounded-lg border border-accent-primary/20 bg-accent-primary/[0.06] px-3 py-2 text-xs leading-5 text-text-secondary">
                선택한 서버에 『방 제목』 카테고리와 대기실·팀 음성 채널이
                생성됩니다. 참가자는{" "}
                <strong className="text-text-primary">
                  실제 대기실에 입장해야 시작
                </strong>
                할 수 있고, 팀 확정 후 봇이 팀 채널로 자동 이동시킵니다. 서버는
                방 생성 후 변경할 수 없습니다.
              </div>
            )}
          </div>

          {/* 방장 권한과 선수 참가 여부는 별개다. 중계·대회 운영자는 선수 슬롯을 차지하지 않는다. */}
          <div data-tour="room-create-host-role">
            <label className="mb-3 block text-sm font-semibold text-text-primary">
              방장 참여 방식
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setHostAsSpectator(false)}
                aria-pressed={!hostAsSpectator}
                className={`rounded-lg border-2 p-3 text-left transition-all ${
                  !hostAsSpectator
                    ? "border-accent-primary bg-accent-primary/10"
                    : "border-bg-tertiary bg-bg-tertiary/50 hover:border-bg-elevated"
                }`}
              >
                <span className="flex items-center gap-2 font-bold text-text-primary">
                  <Users className="h-4 w-4 text-accent-primary" />
                  선수로 참가
                </span>
                <span className="mt-1 block text-xs leading-5 text-text-secondary">
                  방장도 선수 정원과 팀 편성에 포함됩니다.
                </span>
              </button>
              <button
                type="button"
                onClick={() => setHostAsSpectator(true)}
                aria-pressed={hostAsSpectator}
                className={`rounded-lg border-2 p-3 text-left transition-all ${
                  hostAsSpectator
                    ? "border-accent-primary bg-accent-primary/10"
                    : "border-bg-tertiary bg-bg-tertiary/50 hover:border-bg-elevated"
                }`}
              >
                <span className="flex items-center gap-2 font-bold text-text-primary">
                  <Eye className="h-4 w-4 text-accent-primary" />
                  운영자로 진행
                </span>
                <span className="mt-1 block text-xs leading-5 text-text-secondary">
                  선수 슬롯 없이 관전하며 방을 운영합니다.
                </span>
              </button>
            </div>
            {hostAsSpectator && (
              <p className="mt-2 text-xs text-accent-primary">
                게임 계정 없이도 생성할 수 있으며, 시작·편성·결과 입력 권한은
                그대로 유지됩니다.
              </p>
            )}
          </div>

          {/* 참가 인원 */}
          <div data-tour="room-create-size">
            <label className="block text-text-primary text-sm font-semibold mb-3">
              <Users className="w-4 h-4 inline mr-2" />
              참가 인원
            </label>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              {playerOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => handleParticipantChange(option.value)}
                  className={`p-3 rounded-lg border-2 transition-all text-left ${
                    maxParticipants === option.value
                      ? "border-accent-primary bg-accent-primary/10"
                      : "border-bg-tertiary hover:border-bg-elevated bg-bg-tertiary/50"
                  }`}
                >
                  <div className="font-bold text-text-primary">
                    {option.label}
                  </div>
                  <div className="text-xs text-text-secondary">
                    {option.description}
                  </div>
                  <div className="text-xs text-accent-primary mt-1">
                    {option.format}
                  </div>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs leading-5 text-text-tertiary">
              선수로 참가하는 인원만 계산합니다. 운영자 방장과 관전자는 이
              정원에서 제외되며, 자동 밸런스·자유 팀 선택은 정원이 모두 차야
              시작할 수 있습니다.
            </p>
          </div>

          {/* 더블 일리미네이션 옵션 (4/8팀 전용) */}
          {selectedPlayerOption?.supportsDE && (
            <div className="px-4 py-3 bg-bg-tertiary/50 rounded-lg border border-bg-elevated">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <GitBranch className="w-5 h-5 text-accent-primary" />
                  <div>
                    <div
                      id="double-elimination-label"
                      className="text-text-primary font-medium"
                    >
                      더블 일리미네이션
                    </div>
                    <div className="text-text-secondary text-xs">
                      패자도 패자조에서 재도전 가능 (총 경기 수 증가)
                    </div>
                  </div>
                </div>
                <Switch
                  checked={useDoubleElim}
                  onCheckedChange={setUseDoubleElim}
                  aria-labelledby="double-elimination-label"
                />
              </div>
              {useDoubleElim && (
                <p className="text-xs text-accent-primary mt-2">
                  {selectedPlayerOption.teams === 4
                    ? "4팀 DE: 승자조(3경기) + 패자조(2경기) + 그랜드파이널(1경기) = 총 6경기"
                    : "8팀 DE: 승자조(7경기) + 패자조(6경기) + 그랜드파이널(1경기) = 총 14경기"}
                </p>
              )}
            </div>
          )}

          {/* 다전제 프리셋 — 더블 일리미네이션은 아직 단판만 지원한다 */}
          {gameTitle === "LOL" &&
            !(selectedPlayerOption?.supportsDE && useDoubleElim) && (
              <div data-tour="room-create-series">
                <SeriesPresetSelector
                  teamCount={selectedPlayerOption?.teams ?? 0}
                  value={seriesPreset}
                  onChange={setSeriesPreset}
                />
              </div>
            )}

          {/* 팀 구성 방식 */}
        </div>

        <div className="space-y-6">
          <div data-tour="room-create-team-mode">
            <label className="block text-text-primary text-sm font-semibold mb-3">
              <Trophy className="w-4 h-4 inline mr-2" />팀 구성 방식
            </label>
            <div className="space-y-3">
              {TEAM_MODES.filter((mode) =>
                game.teamModes.includes(mode.value),
              ).map((mode) => (
                <div
                  key={mode.value}
                  className={`flex w-full items-start gap-1 rounded-lg border-2 p-2 transition-all ${
                    teamMode === mode.value
                      ? "border-accent-primary bg-accent-primary/10"
                      : "border-bg-tertiary hover:border-bg-elevated bg-bg-tertiary/50"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setTeamMode(mode.value)}
                    aria-pressed={teamMode === mode.value}
                    className="flex min-w-0 flex-1 items-start gap-4 rounded-md p-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary"
                  >
                    <div
                      className={`p-2 rounded-lg ${teamMode === mode.value ? "bg-accent-primary text-accent-on" : "bg-bg-elevated text-text-secondary"}`}
                    >
                      {mode.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-text-primary">
                        {mode.label}
                      </div>
                      <div className="text-sm text-text-secondary mt-1">
                        {mode.description}
                      </div>
                    </div>
                    <div
                      className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border-2 ${
                        teamMode === mode.value
                          ? "border-accent-primary bg-accent-primary"
                          : "border-text-tertiary"
                      }`}
                    >
                      {teamMode === mode.value && (
                        <div className="h-2 w-2 rounded-full bg-white" />
                      )}
                    </div>
                  </button>
                  <TeamModeHelp mode={mode.value} />
                </div>
              ))}
            </div>
          </div>

          {/* 경매 드래프트 상세 설정 */}
          {teamMode === "AUCTION" && (
            <div
              data-tour="room-create-team-settings"
              className="p-4 bg-bg-tertiary/50 rounded-lg border border-bg-elevated space-y-4"
            >
              <div className="flex items-center gap-2 text-text-primary font-semibold">
                <Info className="w-4 h-4" />
                경매 설정
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-text-secondary text-xs mb-1">
                    시작 포인트
                  </label>
                  <select
                    value={startingPoints}
                    onChange={(e) => setStartingPoints(Number(e.target.value))}
                    className="w-full input text-sm"
                  >
                    <option value={500}>500 포인트</option>
                    <option value={1000}>1,000 포인트</option>
                    <option value={1500}>1,500 포인트</option>
                    <option value={2000}>2,000 포인트</option>
                  </select>
                  <p className="mt-1 text-[11px] leading-4 text-text-tertiary">
                    각 팀장이 선수 영입에 사용할 전체 예산입니다.
                  </p>
                </div>
                <div>
                  <label className="block text-text-secondary text-xs mb-1">
                    최소 입찰 단위
                  </label>
                  <select
                    value={minBidIncrement}
                    onChange={(e) => setMinBidIncrement(Number(e.target.value))}
                    className="w-full input text-sm"
                  >
                    <option value={10}>10 포인트</option>
                    <option value={25}>25 포인트</option>
                    <option value={50}>50 포인트</option>
                    <option value={100}>100 포인트</option>
                  </select>
                  <p className="mt-1 text-[11px] leading-4 text-text-tertiary">
                    현재 최고가보다 한 번에 올려야 하는 최소 금액입니다.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-text-secondary text-xs mb-1">
                  입찰 제한 시간
                </label>
                <select
                  value={bidTimeLimit}
                  onChange={(e) => setBidTimeLimit(Number(e.target.value))}
                  className="w-full input text-sm"
                >
                  <option value={15}>15초</option>
                  <option value={30}>30초</option>
                  <option value={45}>45초</option>
                  <option value={60}>60초</option>
                </select>
                <p className="mt-1 text-[11px] leading-4 text-text-tertiary">
                  새 선수의 최초 마감 시간입니다. 입찰이 들어오면 10초씩
                  연장되며 현재 시점 기준 최대 30초까지 늘어납니다.
                </p>
              </div>

              <div>
                <label className="block text-text-secondary text-xs mb-1">
                  팀장 선정 방식
                </label>
                <select
                  value={auctionCaptainSelection}
                  onChange={(e) =>
                    setAuctionCaptainSelection(
                      e.target.value as "TIER" | "MANUAL" | "VOLUNTEER",
                    )
                  }
                  className="w-full input text-sm"
                >
                  <option value="TIER">자동 (고도화 점수 기준 상위 N명)</option>
                  <option value="MANUAL">방장 직접 지명</option>
                  <option value="VOLUNTEER">자원 모집 (30초 타이머)</option>
                </select>
                {auctionCaptainSelection === "VOLUNTEER" && (
                  <p className="text-xs text-text-tertiary mt-1">
                    경매 시작 시 30초 동안 자원자를 모집합니다. 방장은 조기 마감
                    가능. 아무도 안 하면 고도화 점수 기준으로 자동 선정합니다.
                  </p>
                )}
                {auctionCaptainSelection === "MANUAL" && (
                  <p className="text-xs text-text-tertiary mt-1">
                    경매 시작 전 방장이 참가자 중 팀장을 직접 지명합니다.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 스네이크 드래프트 상세 설정 */}
          {teamMode === "SNAKE_DRAFT" && (
            <div
              data-tour="room-create-team-settings"
              className="p-4 bg-bg-tertiary/50 rounded-lg border border-bg-elevated space-y-4"
            >
              <div className="flex items-center gap-2 text-text-primary font-semibold">
                <Info className="w-4 h-4" />
                스네이크 드래프트 설정
              </div>

              <div>
                <label className="block text-text-secondary text-xs mb-1">
                  팀장 선정 방식
                </label>
                <select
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
                <label className="block text-text-secondary text-xs mb-1">
                  픽 제한 시간
                </label>
                <select
                  value={pickTimeLimit}
                  onChange={(e) => setPickTimeLimit(Number(e.target.value))}
                  className="w-full input text-sm"
                >
                  <option value={30}>30초</option>
                  <option value={45}>45초</option>
                  <option value={60}>60초</option>
                  <option value={90}>90초</option>
                </select>
                <p className="mt-1 text-[11px] leading-4 text-text-tertiary">
                  팀장이 한 명을 지명할 수 있는 시간입니다. 제한 시간이 끝나면
                  현재 순서가 서버 기준으로 처리됩니다.
                </p>
              </div>
            </div>
          )}

          {/* 상세 설정 */}
          <div
            data-tour="room-create-options"
            // 오른쪽 칸 폭에서 두 칸으로 나누면 설명이 서너 줄로 접힌다 — 한 줄에 하나씩
            className="grid grid-cols-1 gap-2.5"
          >
            {/* 비공개 설정 */}
            <div className="px-4 py-3 bg-bg-tertiary/50 rounded-lg border border-bg-elevated">
              <div className="flex items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  {isPrivate ? (
                    <Lock className="w-5 h-5 shrink-0 text-accent-gold" />
                  ) : (
                    <Unlock className="w-5 h-5 shrink-0 text-text-secondary" />
                  )}
                  <div>
                    <div
                      id="private-room-label"
                      className="whitespace-nowrap text-text-primary font-medium"
                    >
                      비공개 방
                    </div>
                    <div className="text-text-secondary text-xs">
                      비밀번호를 사용합니다
                    </div>
                  </div>
                </div>
                <Switch
                  checked={isPrivate}
                  onCheckedChange={setIsPrivate}
                  aria-labelledby="private-room-label"
                />
              </div>

              {isPrivate && (
                <div className="mt-4">
                  <label
                    htmlFor="password"
                    className="block text-text-secondary text-xs mb-1"
                  >
                    비밀번호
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
            </div>
            {/* 관전 허용 설정 */}
            <div className="px-4 py-3 bg-bg-tertiary/50 rounded-lg border border-bg-elevated">
              {/* 이름·설명을 세로로 쌓는다 — 예전엔 가로로 나란히 놓여 좁은 칸에서
                  "관전 허용"이 한 글자씩 세로로 밀렸다 */}
              <div className="flex h-full items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  {allowSpectators ? (
                    <Eye className="w-5 h-5 shrink-0 text-accent-success" />
                  ) : (
                    <EyeOff className="w-5 h-5 shrink-0 text-text-secondary" />
                  )}
                  <div className="min-w-0">
                    <div
                      id="allow-spectators-label"
                      className="whitespace-nowrap text-text-primary font-medium"
                    >
                      관전 허용
                    </div>
                    <div className="text-text-secondary text-xs">
                      다른 유저가 관전자로 입장할 수 있습니다
                    </div>
                  </div>
                </div>
                <Switch
                  checked={allowSpectators}
                  onCheckedChange={setAllowSpectators}
                  aria-labelledby="allow-spectators-label"
                />
              </div>
            </div>
            {/* 방장 퇴장 시 해산 설정 */}
            <div className="px-4 py-3 bg-bg-tertiary/50 rounded-lg border border-bg-elevated">
              <div className="flex h-full items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <DoorOpen
                    className={`w-5 h-5 shrink-0 ${
                      closeOnHostLeave
                        ? "text-accent-warning"
                        : "text-text-secondary"
                    }`}
                  />
                  <div className="min-w-0">
                    <div
                      id="close-on-host-leave-label"
                      className="whitespace-nowrap text-text-primary font-medium"
                    >
                      방장 퇴장 시 해산
                    </div>
                    <div className="text-text-secondary text-xs">
                      대기실에서 방장이 나가면 방이 사라집니다
                    </div>
                  </div>
                </div>
                <Switch
                  checked={closeOnHostLeave}
                  onCheckedChange={setCloseOnHostLeave}
                  aria-labelledby="close-on-host-leave-label"
                />
              </div>
            </div>
            {/* 스트리머 모드 — 인증된 스트리머의 롤 방에서만 보인다 */}
            {canUseStreamerMode && (
              <div className="px-4 py-3 bg-bg-tertiary/50 rounded-lg border border-bg-elevated">
                <div className="flex h-full items-center justify-between gap-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <Radio
                      className={`w-5 h-5 shrink-0 ${
                        streamerMode
                          ? "text-accent-primary"
                          : "text-text-secondary"
                      }`}
                    />
                    <div className="min-w-0">
                      <div
                        id="streamer-mode-label"
                        className="whitespace-nowrap text-text-primary font-medium"
                      >
                        스트리머 모드
                      </div>
                      <div className="text-text-secondary text-xs">
                        경기 승패는 방장만 입력할 수 있습니다
                      </div>
                    </div>
                  </div>
                  <Switch
                    checked={streamerMode}
                    onCheckedChange={setStreamerMode}
                    aria-labelledby="streamer-mode-label"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 요약 */}
      <div
        data-tour="room-create-submit"
        className="p-4 bg-accent-primary/5 rounded-lg border border-accent-primary/20"
      >
        <div className="text-sm text-text-secondary">
          <span className="font-semibold text-text-primary">
            {selectedPlayerOption?.label}
          </span>{" "}
          ({selectedPlayerOption?.description}) •{" "}
          <span className="font-semibold text-text-primary">
            {TEAM_MODES.find((m) => m.value === teamMode)?.label}
          </span>
          {selectedPlayerOption?.supportsDE && (
            <>
              {" "}
              •{" "}
              <span
                className={
                  useDoubleElim ? "text-accent-primary font-semibold" : ""
                }
              >
                {useDoubleElim ? "더블 일리미네이션" : "싱글 일리미네이션"}
              </span>
            </>
          )}{" "}
          •{" "}
          <span
            className={isPrivate ? "text-accent-gold" : "text-accent-success"}
          >
            {isPrivate ? "비공개" : "공개"}
          </span>
          • <span>{allowSpectators ? "관전 허용" : "관전 비허용"}</span> •{" "}
          {closeOnHostLeave && <span>방장 퇴장 시 해산 • </span>}
          {canUseStreamerMode && streamerMode && (
            <span className="whitespace-nowrap">스트리머 모드 • </span>
          )}
          <span>{hostAsSpectator ? "운영자 방장" : "선수 방장"}</span> •{" "}
          <span className="font-semibold text-text-primary">
            {selectedDiscordServerLabel}
          </span>
        </div>
      </div>

      {/* 에러 메시지 (계정 연동 에러 시 안내 링크 포함) */}
      {errorMessage &&
        (() => {
          const isDiscordError = errorMessage.includes("DISCORD_NOT_LINKED");
          const isRiotError = errorMessage.includes("RIOT_NOT_LINKED");
          const displayMessage = errorMessage.includes("::")
            ? errorMessage.split("::")[1]
            : errorMessage;

          return (
            <div className="p-4 bg-accent-danger/10 border border-accent-danger/20 rounded-lg">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-accent-danger shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <p className="text-accent-danger text-sm font-medium">
                    {displayMessage}
                  </p>
                  {/* 계정 연동 페이지로 안내 */}
                  {isDiscordError && (
                    <Link
                      href="/settings"
                      className="inline-block text-sm text-accent-primary hover:underline"
                    >
                      설정 페이지에서 Discord 연동하기 →
                    </Link>
                  )}
                  {isRiotError && (
                    <Link
                      href="/settings/game-accounts/lol"
                      className="inline-block text-sm text-accent-primary hover:underline"
                    >
                      Riot 계정 연동하기 →
                    </Link>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

      {/* 버튼 */}
      <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-col-reverse gap-3 border-t border-bg-tertiary bg-bg-secondary/95 px-4 py-4 shadow-[0_-12px_28px_rgb(0_0_0/0.18)] backdrop-blur-sm sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="w-full px-6 py-2.5 bg-bg-tertiary hover:bg-bg-elevated text-text-primary font-semibold rounded-lg transition-colors sm:w-auto"
          disabled={isLoading}
        >
          취소
        </button>
        <button
          type="submit"
          className="flex w-full items-center justify-center gap-2 px-6 py-2.5 bg-accent-primary hover:bg-accent-hover text-accent-on font-semibold rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed sm:w-auto"
          disabled={isLoading}
        >
          {isLoading ? (
            <>
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              생성 중...
            </>
          ) : (
            "방 생성"
          )}
        </button>
      </div>
    </form>
  );
}
