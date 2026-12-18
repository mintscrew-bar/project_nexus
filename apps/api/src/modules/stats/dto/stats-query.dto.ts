import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from "class-validator";

const QUEUE_GROUPS = ["ranked", "normal", "aram", "custom", "all"] as const;
export type QueueGroupQuery = (typeof QUEUE_GROUPS)[number];

// /stats/users/search
export class SearchUsersQueryDto {
  @IsString()
  @IsNotEmpty({ message: "검색어(q)는 필수입니다." })
  q: string;

  @IsOptional()
  @IsInt({ message: "limit는 정수여야 합니다." })
  @Min(1, { message: "limit는 1 이상이어야 합니다." })
  @Max(50, { message: "limit는 50 이하여야 합니다." })
  limit?: number = 10;
}

// /stats/summoner/:gameName/:tagLine/matches
export class MatchHistoryQueryDto {
  @IsOptional()
  @IsInt({ message: "count는 정수여야 합니다." })
  @Min(1, { message: "count는 1 이상이어야 합니다." })
  @Max(100, { message: "count는 100 이하여야 합니다." })
  count?: number = 20;

  @IsOptional()
  @IsInt({ message: "queueId는 정수여야 합니다." })
  queueId?: number;

  @IsOptional()
  @IsInt({ message: "start는 정수여야 합니다." })
  @Min(0, { message: "start는 0 이상이어야 합니다." })
  start?: number = 0;
}

// /stats/feed/:puuid — 소환사 전적 목록(저장분 먼저, 새 판은 뒤에서)
export class SummonerFeedQueryDto {
  /** 큐 번호 — 쉼표로 여러 개(일반 = 400,430). 비우면 전체 */
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,5}(,\d{1,5}){0,3}$/, {
    message: "queueIds는 쉼표로 나눈 큐 번호여야 합니다.",
  })
  queueIds?: string;

  @IsOptional()
  @IsInt({ message: "start는 정수여야 합니다." })
  @Min(0, { message: "start는 0 이상이어야 합니다." })
  @Max(200, { message: "start는 200 이하여야 합니다." })
  start?: number = 0;

  @IsOptional()
  @IsInt({ message: "count는 정수여야 합니다." })
  @Min(1, { message: "count는 1 이상이어야 합니다." })
  @Max(100, { message: "count는 100 이하여야 합니다." })
  count?: number = 10;

  /** "1" 이면 3분이 안 지났어도 Riot 목록을 다시 받는다(「새로고침」) */
  @IsOptional()
  @IsIn(["1"], { message: "refresh는 1만 쓸 수 있습니다." })
  refresh?: string;
}

// /stats/user/:userId/riot-matches
export class UserMatchHistoryQueryDto {
  @IsOptional()
  @IsInt({ message: "count는 정수여야 합니다." })
  @Min(1, { message: "count는 1 이상이어야 합니다." })
  @Max(100, { message: "count는 100 이하여야 합니다." })
  count?: number = 20;

  @IsOptional()
  @IsInt({ message: "queueId는 정수여야 합니다." })
  queueId?: number;
}

// /stats/summoner (find user by riot account)
export class FindSummonerQueryDto {
  @IsString()
  @IsNotEmpty({ message: "gameName은 필수입니다." })
  gameName: string;

  @IsString()
  @IsNotEmpty({ message: "tagLine은 필수입니다." })
  tagLine: string;
}

// /stats/refresh/:userId
export class RefreshStatsQueryDto {
  @IsOptional()
  @IsIn(QUEUE_GROUPS, {
    message:
      "queueGroup은 ranked, normal, aram, custom, all 중 하나여야 합니다.",
  })
  queueGroup?: QueueGroupQuery = "ranked";
}
