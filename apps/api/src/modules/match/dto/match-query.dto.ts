import { IsIn, IsInt, IsOptional, IsString, Max, Min } from "class-validator";

export class UserMatchesQueryDto {
  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsInt({ message: "limit는 정수여야 합니다." })
  @Min(1, { message: "limit는 1 이상이어야 합니다." })
  @Max(100, { message: "limit는 100 이하여야 합니다." })
  limit?: number;

  @IsOptional()
  @IsInt({ message: "offset은 정수여야 합니다." })
  @Min(0, { message: "offset은 0 이상이어야 합니다." })
  offset?: number;
}

export class MatchHistoryQueryDto {
  @IsOptional()
  @IsInt({ message: "limit는 정수여야 합니다." })
  @Min(1, { message: "limit는 1 이상이어야 합니다." })
  @Max(100, { message: "limit는 100 이하여야 합니다." })
  limit?: number = 20;

  @IsOptional()
  @IsInt({ message: "offset은 정수여야 합니다." })
  @Min(0, { message: "offset은 0 이상이어야 합니다." })
  offset?: number = 0;

  /**
   * "true" 면 Riot 전적이 수집되지 않은(결과만 있는) 판도 넣는다 — 프로필 내전 기록 목록용.
   * 이 판들은 participant 가 null 이라, participant 를 바로 읽는 다른 화면은 보내지 않는다.
   */
  @IsOptional()
  @IsIn(["true", "false"], {
    message: "includeUncollected 는 true 또는 false 여야 합니다.",
  })
  includeUncollected?: "true" | "false";
}
