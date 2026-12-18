"use client";

import { useState, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { matchApi } from "@/lib/api-client";
import {
  QUEUE_TABS,
  getChampionIcon,
  getQueueTypeName,
  getSummonerSpellIcon,
  calculateTimeAgo,
} from "./match-utils";
import { getDdragonVersion, runeIconUrl } from "@/lib/ddragon";
import { MatchItemSlots } from "./MatchItemSlots";
import { RuneTooltip } from "@/components/RuneTooltip";
import Image from "next/image";
import {
  Loader2,
  Gamepad2,
  Target,
  ChevronDown,
  ChevronUp,
  Shield,
} from "lucide-react";
import { Button } from "@/components/ui";
import { getChampionKoreanName } from "@nexus/types";
import { InternalMatchExpand } from "@/components/matches/internal-match/InternalMatchExpand";
import { InternalMatchView } from "@/components/matches/internal-match/InternalMatchView";
import { riotMatchToDetails } from "./riot-match-adapter";
import { useSummonerFeed } from "./summoner-feed";


// ─── Main Component ──────────────────────────────────

interface RiotMatchListProps {
  gameName: string;
  tagLine: string;
  puuid: string;
  navigateToSummoner: (gameName: string, tagLine: string) => void;
  /** Nexus 유저 ID. 있으면 내전 여부를 대조해 "내전" 배지를 붙인다. */
  nexusUserId?: string | null;
  /**
   * 큐를 바깥에서 정한다(앱 전적 화면 — 큐 탭 하나가 지표·챔피언·목록을 함께 바꾼다).
   * 주면 이 목록은 제목·큐 탭·바깥 상자 없이 줄만 그린다. QUEUE_TABS 의 key.
   */
  queueKey?: string;
  /**
   * 이미 제목이 붙은 칸 안에 놓일 때(앱 내 전적 화면의 「랭크·일반 기록」) true —
   * 바깥 상자와 「Riot 게임 전적」 제목을 빼고 큐 탭과 줄만 그린다. 상자 안에 상자가 또 생겼다.
   */
  bare?: boolean;
}

const RIOT_MATCH_COUNT = 10;

export default function RiotMatchList({
  gameName,
  tagLine,
  puuid,
  navigateToSummoner,
  nexusUserId,
  queueKey,
  bare = false,
}: RiotMatchListProps) {
  // Nexus 내전으로 확인된 Riot 매치 ID 전체.
  // 화면용 매치 히스토리는 페이지네이션되지만 Riot 전적은 무한 스크롤되므로,
  // 그 목록을 재사용하면 오래된 내전이 "사용자 지정"으로 잘못 표시된다.
  // ID만 담은 전용 엔드포인트로 전체를 받아 대조한다.
  // 넥서스 경기 ID 도 같이 받는다 — 내전 판을 펼치면 Riot 화면 대신
  // 넥서스 내전 상세(InternalMatchExpand)를 보여 주기 위해서다.
  const { data: nexusInternalMatches } = useQuery<
    { riotMatchId: string; matchId: string }[]
  >({
    queryKey: ["nexusInternalRiotMatches", nexusUserId],
    queryFn: () => matchApi.getUserInternalRiotMatches(nexusUserId!),
    staleTime: 5 * 60 * 1000,
    enabled: !!nexusUserId,
  });

  /** Riot 매치 ID → 넥서스 경기 ID */
  const nexusMatchIdByRiotId = useMemo(
    () =>
      new Map(
        (nexusInternalMatches ?? []).map((m) => [m.riotMatchId, m.matchId]),
      ),
    [nexusInternalMatches],
  );
  const nexusRiotMatchIds = useMemo(
    () => new Set(nexusMatchIdByRiotId.keys()),
    [nexusMatchIdByRiotId],
  );
  const [selectedQueueId, setSelectedQueueId] = useState<number | undefined>(undefined);
  const [expandedMatches, setExpandedMatches] = useState<Set<string>>(new Set());
  // 한 번이라도 펼친 경기 — 접어도 상세 내용을 살려 둔다. 그릴 때 읽으므로 ref 가 아니라 상태
  const [mountedMatches, setMountedMatches] = useState<Set<string>>(new Set());
  // 아이템 아이콘 CDN 폴백용 ddragon 버전 (패치 자동 추적, ~1h 캐시)
  const [ddragonVersion, setDdragonVersion] = useState<string>("");
  useEffect(() => {
    getDdragonVersion().then(setDdragonVersion).catch(() => {});
  }, []);

  // 바깥에서 큐를 정해 주면 그 큐를 쓴다(큐가 바뀌면 부모가 key 로 이 목록을 새로 만든다)
  const embedded = queueKey !== undefined;
  const activeQueueId = embedded
    ? QUEUE_TABS.find((tab) => tab.key === queueKey)?.queueId
    : selectedQueueId;
  // 보여 줄 판 수 — 「더보기」마다 10판씩 늘린다
  const [visibleCount, setVisibleCount] = useState(RIOT_MATCH_COUNT);

  // 저장된 판은 바로 오고, 새 판은 서버가 뒤에서 받아 다시 읽을 때 채워진다
  const {
    data: feed,
    isLoading: isLoadingRiotMatches,
    isError: isRiotMatchError,
    isPlaceholderData: isLoadingMoreRiotMatches,
    refetch: refetchRiotMatches,
  } = useSummonerFeed({
    puuid,
    // 일반 탭은 일반(400)과 드래프트(430)를 함께 본다
    queueIds:
      activeQueueId === undefined
        ? undefined
        : activeQueueId === 400
          ? [400, 430]
          : [activeQueueId],
    count: visibleCount,
    enabled: !!gameName && !!tagLine,
  });

  const riotMatches: any[] = feed?.matches ?? [];
  const hasMoreRiotMatches = !!feed?.hasMore && visibleCount < 100;
  const loadMoreRiotMatches = () =>
    setVisibleCount((count) => Math.min(100, count + RIOT_MATCH_COUNT));
  /** 서버가 뒤에서 새 판을 받는 중 */
  const isSyncing = !!feed?.sync.active;
  /** 저장분이 하나도 없는데 Riot 목록도 못 받았다 — 「전적 없음」과 구분한다 */
  const syncFailed = !!feed?.sync.failed && !isSyncing;

  // 큐 탭 변경 시 카드 확장 상태 초기화(펼친 상세의 탭·타임라인은 상세 화면이 스스로 든다)
  const handleQueueChange = (queueId: number | undefined) => {
    setSelectedQueueId(queueId);
    setVisibleCount(RIOT_MATCH_COUNT);
    setExpandedMatches(new Set());
    setMountedMatches(new Set());
  };

  const toggleMatchExpand = (matchId: string) => {
    if (!mountedMatches.has(matchId)) {
      setMountedMatches((prev) => new Set(prev).add(matchId));
    }
    setExpandedMatches(prev => {
      const newSet = new Set(prev);
      if (newSet.has(matchId)) newSet.delete(matchId);
      else newSet.add(matchId);
      return newSet;
    });
  };

  return (
    <div
      className={
        embedded || bare
          ? "min-w-0"
          : "bg-bg-secondary border border-bg-tertiary rounded-xl p-3 sm:p-6"
      }
    >
      {!embedded && (
        <>
          {!bare && (
          <div className="flex items-center justify-between mb-3 sm:mb-4">
            <h2 className="text-sm sm:text-xl font-bold text-text-primary flex items-center gap-2">
              <Gamepad2 className="h-4 w-4 sm:h-5 sm:w-5 text-accent-primary" />
              Riot 게임 전적
            </h2>
            {isSyncing && riotMatches.length > 0 && (
              <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-text-tertiary">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                새 전적 받는 중
              </span>
            )}
          </div>
          )}

          {/* Queue Type Tabs — 제목 없는 모양에서는 탭 줄의 바탕 상자도 뺀다 */}
          <div className={`flex gap-0.5 sm:gap-1 overflow-x-auto ${bare ? "mb-2" : "bg-bg-tertiary/50 rounded-lg p-0.5 sm:p-1 mb-3 sm:mb-4"}`}>
            {QUEUE_TABS.map((tab) => (
              <button
                key={tab.key}
                onClick={() => handleQueueChange(tab.queueId)}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedQueueId === tab.queueId
                    ? "bg-accent-primary text-accent-on"
                    : "text-text-secondary hover:text-text-primary hover:bg-bg-elevated"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </>
      )}

      {/* Match List */}
      {isLoadingRiotMatches ? (
        <div className="text-center py-16">
          <Loader2 className="h-16 w-16 text-text-tertiary mx-auto mb-4 animate-spin" />
          <p className="text-text-secondary">Riot 전적을 불러오는 중...</p>
        </div>
      ) : isRiotMatchError ? (
        <div className="text-center py-16">
          <Gamepad2 className="h-16 w-16 text-text-tertiary mx-auto mb-4 opacity-50" />
          <h3 className="text-lg font-semibold text-text-primary mb-2">전적 불러오기 실패</h3>
          <p className="text-text-secondary mb-4">Riot 전적을 불러올 수 없습니다</p>
          <Button onClick={() => refetchRiotMatches()}>다시 시도</Button>
        </div>
      ) : riotMatches.length === 0 && isSyncing ? (
        // 저장해 둔 판이 없는 소환사 — 서버가 Riot 에서 받는 중이다(받는 대로 줄이 채워진다)
        <div className={embedded ? "py-10 text-center" : "text-center py-16"}>
          <Loader2 className={`${embedded ? "h-8 w-8 mb-3" : "h-12 w-12 mb-4"} text-text-tertiary mx-auto animate-spin`} />
          <p className="text-sm text-text-secondary">전적을 받아 오는 중이에요</p>
        </div>
      ) : riotMatches.length === 0 && syncFailed ? (
        <div className={embedded ? "py-10 text-center" : "text-center py-16"}>
          {!embedded && <Gamepad2 className="h-16 w-16 text-text-tertiary mx-auto mb-4 opacity-50" />}
          <h3 className={`${embedded ? "text-sm" : "text-lg"} font-semibold text-text-primary mb-2`}>전적을 받아 오지 못했어요</h3>
          <p className="text-sm text-text-secondary mb-4">Riot 응답이 늦어지고 있어요. 조금 뒤 다시 받아 보세요.</p>
          <Button onClick={() => refetchRiotMatches()}>다시 받기</Button>
        </div>
      ) : riotMatches.length === 0 ? (
        embedded ? (
          <p className="py-10 text-center text-sm text-text-secondary">이 큐에서 한 게임이 없어요</p>
        ) : (
          <div className="text-center py-16">
            <Target className="h-16 w-16 text-text-tertiary mx-auto mb-4 opacity-50" />
            <h3 className="text-lg font-semibold text-text-primary mb-2">최근 전적이 없습니다</h3>
            <p className="text-text-secondary">최근 플레이한 게임이 없습니다</p>
          </div>
        )
      ) : (
        // 줄 안의 크기는 화면 폭이 아니라 이 목록 칸의 폭으로 정한다(container query).
        // 전적 페이지에서 이 목록은 화면의 2/3 칸(1280 화면에서 763px)에 들어가는데, 화면 폭 기준(lg)으로
        // 선수 명단을 펴서 내용이 칸보다 100px 넘게 넓어져 오른쪽 명단이 잘렸다(2026-12-17).
        <div className="divide-y divide-bg-tertiary/30 [container-type:inline-size]">
          {riotMatches.map((match) => {
            const participant = match.info.participants.find(
              (p: any) => p.puuid === puuid
            );
            if (!participant) return null;

            const matchId = match.metadata.matchId;
            const isExpanded = expandedMatches.has(matchId);
            const nexusMatchId = nexusMatchIdByRiotId.get(matchId);

            const kda = participant.deaths === 0
              ? "Perfect"
              : ((participant.kills + participant.assists) / participant.deaths).toFixed(2);

            const duration = match.info.gameDuration || 1;
            const gameDurationMin = Math.floor(duration / 60);
            const gameDurationSec = duration % 60;
            const csPerMin = ((participant.totalMinionsKilled + participant.neutralMinionsKilled) / (duration / 60)).toFixed(1);

            const timeAgo = calculateTimeAgo(match.info.gameEndTimestamp);

            const team = match.info.teams.find((t: any) => t.teamId === participant.teamId);
            const teamKills = team?.objectives?.champion?.kills || 1;
            const killParticipation = ((participant.kills + participant.assists) / teamKills * 100).toFixed(0);

            const myTeam = match.info.participants.filter((p: any) => p.teamId === participant.teamId);
            const enemyTeam = match.info.participants.filter((p: any) => p.teamId !== participant.teamId);
            const myTeamWon = participant.win;

            // 캐리 점수: KDA 기반 + 딜량 가중 (MVP/ACE 판정에 공통 사용)
            const getCarryScore = (p: any) =>
              (p.kills * 3 + p.assists * 1.5) / Math.max(p.deaths, 1) + p.totalDamageDealtToChampions / 10000;
            const winningTeam = myTeamWon ? myTeam : enemyTeam;
            const losingTeam = myTeamWon ? enemyTeam : myTeam;
            const mvpPuuid = [...winningTeam].sort((a, b) => getCarryScore(b) - getCarryScore(a))[0]?.puuid ?? null;
            const acePuuid = [...losingTeam].sort((a, b) => getCarryScore(b) - getCarryScore(a))[0]?.puuid ?? null;

            // ─── 특수 태그 계산 ───
            const fmtKill = (label: string, count: number) =>
              count > 1 ? `${label} x${count}` : label;
            const achievementTags: { label: string; cls: string }[] = [];
            if (participant.pentaKills > 0)
              achievementTags.push({ label: fmtKill('펜타킬', participant.pentaKills),  cls: 'bg-red-500/20 border-red-400/50 text-red-300' });
            if (participant.quadraKills > 0)
              achievementTags.push({ label: fmtKill('쿼드라킬', participant.quadraKills), cls: 'bg-orange-500/20 border-orange-400/50 text-orange-300' });
            if (participant.tripleKills > 0)
              achievementTags.push({ label: fmtKill('트리플킬', participant.tripleKills), cls: 'bg-yellow-500/20 border-yellow-400/50 text-yellow-300' });
            if (participant.doubleKills > 0)
              achievementTags.push({ label: fmtKill('더블킬', participant.doubleKills),  cls: 'bg-green-500/20 border-green-400/50 text-green-300' });
            // 리메이크: 3분 30초 미만 게임 (LP 변동 없음)
            const isRemake = duration < 210;
            if (participant.deaths === 0 && !isRemake)
              achievementTags.push({ label: '무결점', cls: 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300' });
            if (participant.firstBloodKill)
              achievementTags.push({ label: '퍼스트 블러드', cls: 'bg-rose-500/20 border-rose-400/50 text-rose-300' });
            if (participant.firstTowerKill)
              achievementTags.push({ label: '퍼스트 타워', cls: 'bg-slate-500/20 border-slate-400/50 text-slate-300' });

            return (
              <div
                key={matchId}
                className={`overflow-hidden transition-all ${isExpanded ? 'bg-bg-secondary/60' : isRemake ? 'bg-bg-tertiary/30' : participant.win ? 'bg-accent-success/[0.06]' : 'bg-accent-danger/[0.06]'}`}
              >
                {/* Match Header */}
                <div
                  className="px-3 sm:px-6 pt-3 sm:pt-5 pb-3 sm:pb-4 cursor-pointer hover:bg-bg-tertiary/30 transition-colors"
                  onClick={() => toggleMatchExpand(matchId)}
                >
                  <div className="flex items-center gap-2 sm:gap-4">
                    <Image
                      src={getChampionIcon(participant.championName)}
                      alt={participant.championName}
                      width={48}
                      height={48}
                      className="w-9 h-9 sm:w-12 sm:h-12 rounded-lg sm:rounded-xl flex-shrink-0"
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    />

                    {/* 소환사 주문 둘 + 핵심 룬·보조 룬 계열 — 초상화 옆 두 칸씩 두 줄(폰에서는 숨김).
                        예전에는 챔피언 이름 아래 14px 한 줄이라 작고, 줄이 하나 더 늘었다 */}
                    <div className="hidden sm:grid grid-cols-2 gap-0.5 flex-shrink-0 -ml-2">
                      <Image
                        src={getSummonerSpellIcon(participant.summoner1Id)}
                        alt="소환사 주문"
                        width={22}
                        height={22}
                        className="h-[22px] w-[22px] rounded"
                        onError={(e) => { e.currentTarget.style.opacity = '0.3'; }}
                      />
                      {participant.perks?.styles?.[0]?.selections?.[0]?.perk ? (
                        <RuneTooltip runeId={participant.perks.styles[0].selections[0].perk}>
                          <Image
                            src={runeIconUrl({ runeId: participant.perks.styles[0].selections[0].perk })}
                            unoptimized
                            alt="핵심 룬"
                            width={22}
                            height={22}
                            className="h-[22px] w-[22px] rounded-full bg-bg-tertiary cursor-help"
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          />
                        </RuneTooltip>
                      ) : (
                        <span className="h-[22px] w-[22px]" />
                      )}
                      <Image
                        src={getSummonerSpellIcon(participant.summoner2Id)}
                        alt="소환사 주문"
                        width={22}
                        height={22}
                        className="h-[22px] w-[22px] rounded"
                        onError={(e) => { e.currentTarget.style.opacity = '0.3'; }}
                      />
                      {participant.perks?.styles?.[1]?.style ? (
                        <RuneTooltip runeId={participant.perks.styles[1].style}>
                          <Image
                            src={runeIconUrl({ runeId: participant.perks.styles[1].style })}
                            unoptimized
                            alt="보조 룬 계열"
                            width={22}
                            height={22}
                            className="h-[22px] w-[22px] rounded-full bg-bg-tertiary p-0.5 cursor-help"
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          />
                        </RuneTooltip>
                      ) : (
                        <span className="h-[22px] w-[22px]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-shrink-0">
                      <div className="flex items-center gap-1 sm:gap-1.5 mb-0.5">
                        <span className={`font-bold text-xs sm:text-sm ${isRemake ? "text-text-tertiary" : participant.win ? "text-accent-success" : "text-accent-danger"}`}>
                          {isRemake ? "리메이크" : participant.win ? "승리" : "패배"}
                        </span>
                        <span className="text-[10px] sm:text-xs text-text-secondary truncate hidden sm:inline">{getQueueTypeName(match.info.queueId, match.info.gameType, nexusRiotMatchIds.has(matchId))}</span>
                      </div>
                      <div className="text-[10px] sm:text-xs text-text-tertiary">{gameDurationMin}:{gameDurationSec.toString().padStart(2, '0')} · {timeAgo}</div>
                      <div className="text-[10px] sm:text-xs text-text-tertiary truncate">{getChampionKoreanName(participant.championName)}</div>

                    </div>

                    <div className="text-center flex-shrink-0">
                      <div className="text-xs sm:text-sm font-bold text-text-primary">
                        {participant.kills}/<span className="text-accent-danger">{participant.deaths}</span>/{participant.assists}
                      </div>
                      <div className="text-[10px] sm:text-xs text-text-secondary">{kda} KDA</div>
                    </div>

                    {/* CS/킬관여 — 모바일 숨김 */}
                    <div className="hidden md:flex items-center gap-3 flex-shrink-0">
                      <div className="text-center">
                        <div className="text-sm font-medium text-text-primary">{participant.totalMinionsKilled + participant.neutralMinionsKilled}</div>
                        <div className="text-xs text-text-tertiary">CS</div>
                      </div>
                      <div className="text-center hidden [@container(min-width:820px)]:block">
                        <div className="text-sm font-medium text-text-primary">{killParticipation}%</div>
                        <div className="text-xs text-text-tertiary">킬관여</div>
                      </div>
                    </div>

                    {/* 아이템 — 네 칸씩 두 줄(아이템 여섯 + 장신구 + 역할 퀘스트 칸). 폰은 아래 둘째 줄에 한 줄로 */}
                    <MatchItemSlots
                      participant={participant}
                      version={ddragonVersion}
                      layout="grid"
                      className="hidden sm:grid flex-shrink-0"
                    />

                    <div className="flex-1" />

                    {/* 참가자 목록 — 모바일 숨김 */}
                    {/* 참가자 목록 — 목록 칸이 좁으면 숨기고, 중간 폭에서는 조금 좁혀서 보인다 */}
                    <div className="hidden [@container(min-width:700px)]:flex gap-2 flex-shrink-0" onClick={e => e.stopPropagation()}>
                      <div className="flex flex-col justify-center gap-0.5 w-16 [@container(min-width:780px)]:w-20 [@container(min-width:900px)]:w-24 [@container(min-width:1000px)]:w-36 [@container(min-width:1100px)]:w-44">
                        {myTeam.map((p: any) => {
                          const isMvp = p.puuid === mvpPuuid;
                          const isAce = p.puuid === acePuuid;
                          const isMe = p.puuid === puuid;
                          const name = p.riotIdGameName || p.summonerName || p.championName;
                          return (
                            <div
                              key={p.puuid}
                              className={`flex items-center gap-1 cursor-pointer hover:opacity-80 transition-opacity text-xs ${isMe ? 'text-accent-primary font-semibold' : 'text-text-tertiary'}`}
                              onClick={() => { if (p.riotIdGameName && p.riotIdTagline) navigateToSummoner(p.riotIdGameName, p.riotIdTagline); }}
                              title={`${p.riotIdGameName || p.summonerName}#${p.riotIdTagline || ''}`}
                            >
                              {/* 목록 칸이 넓을 때만(앱 전적 화면) — 누가 뭘 했는지 이름만으로는 안 보인다 */}
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={getChampionIcon(p.championName)} alt="" className="hidden [@container(min-width:1000px)]:block h-3.5 w-3.5 rounded-sm shrink-0" />
                              {isMvp && <span className="text-[9px] font-bold bg-yellow-500/90 text-yellow-950 px-0.5 rounded shrink-0">MVP</span>}
                              {isAce && <span className="text-[9px] font-bold bg-purple-500/80 text-white px-0.5 rounded shrink-0">ACE</span>}
                              <span className="truncate">{name}</span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="w-px bg-bg-tertiary/50 self-stretch" />
                      <div className="flex flex-col justify-center gap-0.5 w-16 [@container(min-width:780px)]:w-20 [@container(min-width:900px)]:w-24 [@container(min-width:1000px)]:w-36 [@container(min-width:1100px)]:w-44 min-w-0">
                        {enemyTeam.map((p: any) => {
                          const isMvp = p.puuid === mvpPuuid;
                          const isAce = p.puuid === acePuuid;
                          const name = p.riotIdGameName || p.summonerName || p.championName;
                          return (
                            <div
                              key={p.puuid}
                              className="flex items-center gap-1 cursor-pointer hover:opacity-80 transition-opacity text-xs text-text-tertiary"
                              onClick={() => { if (p.riotIdGameName && p.riotIdTagline) navigateToSummoner(p.riotIdGameName, p.riotIdTagline); }}
                              title={`${p.riotIdGameName || p.summonerName}#${p.riotIdTagline || ''}`}
                            >
                              {/* 목록 칸이 넓을 때만(앱 전적 화면) — 누가 뭘 했는지 이름만으로는 안 보인다 */}
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={getChampionIcon(p.championName)} alt="" className="hidden [@container(min-width:1000px)]:block h-3.5 w-3.5 rounded-sm shrink-0" />
                              {isMvp && <span className="text-[9px] font-bold bg-yellow-500/90 text-yellow-950 px-0.5 rounded shrink-0">MVP</span>}
                              {isAce && <span className="text-[9px] font-bold bg-purple-500/80 text-white px-0.5 rounded shrink-0">ACE</span>}
                              <span className="truncate">{name}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="text-text-tertiary flex-shrink-0">
                      {isExpanded ? <ChevronUp className="h-4 w-4 sm:h-5 sm:w-5" /> : <ChevronDown className="h-4 w-4 sm:h-5 sm:w-5" />}
                    </div>
                  </div>

                  {/* 모바일 전용 2행: 아이템 + CS · 킬관여 · 딜량 */}
                  <div className="flex items-center gap-2 mt-1.5 sm:hidden">
                    {/* 아이템 (item0~item5 + 장신구 + 역할 퀘스트 칸) */}
                    <MatchItemSlots
                      participant={participant}
                      version={ddragonVersion}
                      layout="row"
                      className="flex-shrink-0"
                    />

                    {/* CS */}
                    <div className="flex items-center gap-0.5 flex-shrink-0">
                      <span className="text-[10px] text-text-tertiary">CS</span>
                      <span className="text-[10px] font-medium text-text-secondary">
                        {participant.totalMinionsKilled + participant.neutralMinionsKilled}
                      </span>
                      <span className="text-[9px] text-text-tertiary">({csPerMin}/분)</span>
                    </div>

                    {/* 킬관여 */}
                    <div className="flex items-center gap-0.5 flex-shrink-0">
                      <span className="text-[10px] text-text-tertiary">킬관여</span>
                      <span className="text-[10px] font-medium text-text-secondary">{killParticipation}%</span>
                    </div>

                    {/* 딜량 */}
                    <div className="flex items-center gap-0.5 flex-shrink-0">
                      <span className="text-[10px] text-text-tertiary">딜</span>
                      <span className="text-[10px] font-medium text-text-secondary">
                        {(participant.totalDamageDealtToChampions / 1000).toFixed(1)}k
                      </span>
                    </div>
                  </div>

                  {/* 특수 태그 행 (멀티킬·무결점·퍼스트) — 태그 있을 때만 표시.
                      두 팀 명단이 보이는 폭에서는 윗줄 높이를 명단(다섯 줄)이 정해 초상화 아래가 빈다 —
                      그 빈 자리로 끌어올려 초상화 바로 밑에 붙인다 */}
                  {achievementTags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5 [@container(min-width:700px)]:-mt-3">
                      {achievementTags.map((tag) => (
                        <span
                          key={tag.label}
                          className={`text-[9px] font-bold px-1.5 py-px rounded border ${tag.cls}`}
                        >
                          {tag.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* 내전 판: 넥서스 내전 상세를 펼친다 (어느 목록에서 열든 같은 모양) */}
                {mountedMatches.has(matchId) && nexusMatchId && (
                  <div style={{ display: 'grid', gridTemplateRows: isExpanded ? '1fr' : '0fr', transition: 'grid-template-rows 0.2s ease' }}>
                    <div className="overflow-hidden">
                      <div className="px-1.5 pb-1.5 sm:px-2 sm:pb-2">
                        <InternalMatchExpand matchId={nexusMatchId} />
                      </div>
                    </div>
                  </div>
                )}

                {/* 일반·랭크 판: 내전 상세와 같은 화면을 쓴다 — 탭(종합·빌드·팀 분석·지표)이 어디서 열든 같다.
                    예전에는 따로 그린 화면이라 빌드·타임라인은 여기에만, 팀 분석·지표는 내전에만 있었다 */}
                {mountedMatches.has(matchId) && !nexusMatchId && (
                  <div style={{ display: 'grid', gridTemplateRows: isExpanded ? '1fr' : '0fr', transition: 'grid-template-rows 0.2s ease' }}>
                    <div className="overflow-hidden">
                      <div className="px-1.5 pb-1.5 sm:px-2 sm:pb-2">
                        <InternalMatchView
                          match={riotMatchToDetails(match, puuid)}
                          focusPuuid={puuid}
                          kindLabel={getQueueTypeName(match.info.queueId, match.info.gameType, false)}
                          embedded
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 같이 플레이한 사람 */}
      {riotMatches.length >= 3 && (() => {
        // 팀 동료 빈도 집계 (리메이크 제외)
        const duoMap = new Map<string, { gameName: string; tagLine: string; games: number; wins: number }>();
        for (const match of riotMatches) {
          const me = match.info.participants.find((p: any) => p.puuid === puuid);
          if (!me) continue;
          const gameDur = match.info.gameDuration || 0;
          if (gameDur < 210) continue; // 리메이크 제외
          const teammates = match.info.participants.filter(
            (p: any) => p.teamId === me.teamId && p.puuid !== puuid
          );
          for (const p of teammates) {
            if (!p.riotIdGameName || !p.riotIdTagline) continue;
            const key = `${p.riotIdGameName}#${p.riotIdTagline}`;
            const prev = duoMap.get(key) ?? { gameName: p.riotIdGameName, tagLine: p.riotIdTagline, games: 0, wins: 0 };
            duoMap.set(key, {
              ...prev,
              games: prev.games + 1,
              wins: prev.wins + (me.win ? 1 : 0),
            });
          }
        }
        // 2판 이상 같이 플레이한 사람만 표시, 최대 8명
        const duos = Array.from(duoMap.values())
          .filter(d => d.games >= 2)
          .sort((a, b) => b.games - a.games)
          .slice(0, 8);

        if (!duos.length) return null;

        return (
          <div className="mt-6 pt-6 border-t border-bg-tertiary/50">
            <h3 className="text-sm font-bold text-text-primary mb-3 flex items-center gap-2">
              <Shield className="h-4 w-4 text-accent-primary" />
              같이 플레이한 사람
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {duos.map((duo) => {
                const winRate = Math.round((duo.wins / duo.games) * 100);
                return (
                  <div
                    key={`${duo.gameName}#${duo.tagLine}`}
                    className="flex items-center gap-2 p-2 bg-bg-tertiary/40 rounded-lg cursor-pointer hover:bg-bg-tertiary/70 transition-colors"
                    onClick={() => navigateToSummoner(duo.gameName, duo.tagLine)}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-medium text-text-primary truncate">{duo.gameName}</div>
                      <div className="text-[10px] text-text-tertiary">#{duo.tagLine}</div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-xs font-bold text-text-primary">{duo.games}판</div>
                      <div className={`text-[10px] font-medium ${winRate >= 60 ? 'text-accent-success' : winRate >= 50 ? 'text-blue-400' : 'text-text-tertiary'}`}>
                        {winRate}%
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Load More Button */}
      {riotMatches.length > 0 && hasMoreRiotMatches && (
        <div className="mt-4 text-center">
          <button
            onClick={() => loadMoreRiotMatches()}
            disabled={isLoadingMoreRiotMatches}
            className="px-6 py-2 bg-bg-tertiary hover:bg-bg-elevated border border-bg-elevated rounded-lg text-sm text-text-secondary hover:text-text-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoadingMoreRiotMatches ? (
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                불러오는 중...
              </span>
            ) : (
              "더보기"
            )}
          </button>
        </div>
      )}
    </div>
  );
}
