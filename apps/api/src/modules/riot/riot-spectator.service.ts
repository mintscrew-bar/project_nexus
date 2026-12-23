import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import axios from "axios";
import { RiotRateLimiterService } from "./riot-rate-limiter.service";

// Spectator-V5 API Response Types
export interface CurrentGameParticipant {
  puuid: string;
  championId: number;
  teamId: number;
  spell1Id: number;
  spell2Id: number;
  bot: boolean;
  summonerName?: string;
  riotId?: string;
}

export interface CurrentGameInfo {
  gameId: number;
  gameType: string;
  gameStartTime: number; // epoch milliseconds
  mapId: number;
  gameLength: number; // seconds
  platformId: string;
  gameMode: string;
  bannedChampions: {
    championId: number;
    teamId: number;
    pickTurn: number;
  }[];
  gameQueueConfigId: number;
  participants: CurrentGameParticipant[];
}

export interface LiveGameStatus {
  isLive: boolean;
  gameInfo?: CurrentGameInfo;
  gameLength?: number; // in seconds
  participants?: {
    puuid: string;
    championId: number;
    teamId: number;
    summonerName?: string;
  }[];
  gameStartTime?: number;
}

/** 공개 라이브 조회를 기억하는 시간 — 화면의 폴링 주기(60초)보다 짧게 */
const LIVE_CACHE_TTL_MS = 45 * 1000;
const LIVE_CACHE_MAX_ENTRIES = 500;

@Injectable()
export class RiotSpectatorService {
  private readonly logger = new Logger(RiotSpectatorService.name);
  private readonly apiKey: string;
  private readonly baseUrl: string;
  /** 공개 라이브 조회 결과(PUUID → 게임 정보 또는 null) */
  private readonly liveCache = new Map<
    string,
    { data: CurrentGameInfo | null; expires: number }
  >();

  constructor(
    private readonly configService: ConfigService,
    private readonly rateLimiter: RiotRateLimiterService,
  ) {
    this.apiKey = this.configService.get("RIOT_API_KEY") || "";
    const region = this.configService.get("RIOT_REGION") || "kr";
    this.baseUrl = `https://${region}.api.riotgames.com`;

    if (!this.apiKey) {
      this.logger.warn("RIOT_API_KEY not configured");
    }
  }

  /**
   * 공개 화면용 — 같은 소환사의 "게임 중" 여부를 잠시 기억한다.
   *
   * 로그인 없이 열린 경로가 부를 때마다 Riot 관전 API 를 호출했다(2026-12 전수 점검
   * M-S2). 화면은 60초마다 묻는데, 여러 사람이 같은 소환사를 보거나 누가 반복해서
   * 부르면 그 수만큼 예산이 나갔다. 게임 중이 아니라는 결과(null)도 기억한다.
   * 내전 게임 ID 캡처처럼 최신 값이 필요한 내부 호출은 getActiveGameByPUUID 를 그대로 쓴다.
   */
  async getActiveGameCached(puuid: string): Promise<CurrentGameInfo | null> {
    const now = Date.now();
    const hit = this.liveCache.get(puuid);
    if (hit && hit.expires > now) return hit.data;

    const data = await this.getActiveGameByPUUID(puuid);
    // 넣은 순서대로 밀어내 크기를 묶는다
    this.liveCache.delete(puuid);
    this.liveCache.set(puuid, { data, expires: now + LIVE_CACHE_TTL_MS });
    while (this.liveCache.size > LIVE_CACHE_MAX_ENTRIES) {
      const oldest = this.liveCache.keys().next().value;
      if (oldest === undefined) break;
      this.liveCache.delete(oldest);
    }
    return data;
  }

  /**
   * Get active game by summoner PUUID
   */
  async getActiveGameByPUUID(puuid: string): Promise<CurrentGameInfo | null> {
    if (!this.apiKey) {
      this.logger.error("RIOT_API_KEY not configured");
      return null;
    }

    try {
      const url = `${this.baseUrl}/lol/spectator/v5/active-games/by-summoner/${puuid}`;

      this.logger.log(`Fetching active game for PUUID: ${puuid}`);

      // 전역 예산 공유 (라이브 게임 폴링이 잦아 검색·매치 fetch 예산을 잠식하지 않게)
      await this.rateLimiter.acquireInteractive();

      const response = await axios.get<CurrentGameInfo>(url, {
        headers: {
          "X-Riot-Token": this.apiKey,
        },
        timeout: 10000,
      });

      return response.data;
    } catch (error: any) {
      if (error.response?.status === 404) {
        // No game in progress - this is normal
        this.logger.debug(`No active game for PUUID: ${puuid}`);
        return null;
      }

      if (error.response?.status === 429) {
        this.logger.error("Rate limit exceeded");
        throw new Error("Riot API rate limit exceeded");
      }

      this.logger.error(
        `Error fetching active game for ${puuid}:`,
        error.message,
      );
      return null;
    }
  }

  /**
   * Check if any of the participants are in an active game
   * Returns the first active game found
   */
  async findActiveGameByPUUIDs(puuids: string[]): Promise<LiveGameStatus> {
    if (!this.apiKey) {
      this.logger.error("RIOT_API_KEY not configured");
      return { isLive: false };
    }

    // Try each PUUID until we find an active game
    for (const puuid of puuids) {
      try {
        const gameInfo = await this.getActiveGameByPUUID(puuid);

        if (gameInfo) {
          // Found an active game
          return {
            isLive: true,
            gameInfo,
            gameLength: gameInfo.gameLength,
            gameStartTime: gameInfo.gameStartTime,
            participants: gameInfo.participants.map((p) => ({
              puuid: p.puuid,
              championId: p.championId,
              teamId: p.teamId,
              summonerName: p.summonerName,
            })),
          };
        }

        // spectator-v5: 3,000 req/10s = 300 req/s — 100ms 간격은 안전 마진
        await new Promise((resolve) => setTimeout(resolve, 100));
      } catch (error) {
        this.logger.error(`Error checking PUUID ${puuid}:`, error);
        // Continue to next PUUID
      }
    }

    // No active game found
    return { isLive: false };
  }

  /**
   * Format game length to MM:SS
   */
  formatGameLength(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${minutes}:${secs.toString().padStart(2, "0")}`;
  }

  /**
   * Get game mode display name
   */
  getGameModeDisplayName(gameMode: string): string {
    const modeMap: Record<string, string> = {
      CLASSIC: "소환사의 협곡",
      ARAM: "칼바람 나락",
      TUTORIAL: "튜토리얼",
      URF: "우르프 모드",
      DOOMBOTSTEEMO: "둠봇",
      ONEFORALL: "단일 챔피언",
      ASCENSION: "승천",
      FIRSTBLOOD: "스노우다운",
      KINGPORO: "포로왕",
      SIEGE: "넥서스 공성전",
      ASSASSINATE: "암살",
      ARSR: "무한의 대결",
      DARKSTAR: "다크 스타",
      STARGUARDIAN: "별 수호자",
      PROJECT: "프로젝트",
      GAMEMODEX: "넥서스 블리츠",
      ODYSSEY: "오디세이",
      NEXUSBLITZ: "넥서스 블리츠",
      ULTBOOK: "궁극기 주문서",
    };

    return modeMap[gameMode] || gameMode;
  }
}
