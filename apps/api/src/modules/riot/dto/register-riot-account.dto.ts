import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEnum,
  IsInt,
  IsObject,
  IsIn,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { Transform } from "class-transformer";
import { Role } from "@nexus/database";
import { RANKED_DIVISIONS, RANKED_TIERS } from "../riot-rank.util";
import { normalizeRiotId } from "../riot-id.util";

function optionalUppercase({ value }: { value: unknown }): unknown {
  if (typeof value !== "string") return value;
  const normalized = value.trim().toUpperCase();
  return normalized || undefined;
}

/**
 * 두 칸을 함께 보고 정리한 Riot ID 에서 한 칸 값을 꺼낸다.
 * 암묵 형변환 전의 원본(obj)을 직접 읽으므로 KeepRaw 역할도 한다 —
 * 원본이 문자열이 아니면 그대로 돌려 IsString 이 거르게 한다.
 */
export function riotIdField(field: "gameName" | "tagLine") {
  return ({ obj }: { obj: Record<string, unknown> }) => {
    const raw = obj[field];
    if (typeof raw !== "string") return raw;
    const gameName = typeof obj.gameName === "string" ? obj.gameName : "";
    const tagLine = typeof obj.tagLine === "string" ? obj.tagLine : "";
    return normalizeRiotId(gameName, tagLine)[field];
  };
}

/**
 * 라이엇 계정 등록 DTO
 */
export class RegisterRiotAccountDto {
  // 검사 전에 Riot ID 를 정리한다 — 보이지 않는 문자, "이름#태그" 통째 붙여넣기 등.
  // (정리 전 값으로 길이를 재면 태그 칸에 Riot ID 전체를 넣은 사람이
  //  영어 "tagLine must be shorter than…" 오류를 받았다)
  @Transform(riotIdField("gameName"), { toClassOnly: true })
  @IsString()
  @IsNotEmpty({ message: "게임 닉네임을 입력해주세요." })
  @MaxLength(50, { message: "게임 닉네임이 너무 깁니다." })
  gameName: string;

  @Transform(riotIdField("tagLine"), { toClassOnly: true })
  @IsString()
  @IsNotEmpty({ message: "태그라인을 입력해주세요." })
  @MaxLength(10, {
    message: "태그라인은 Riot ID에서 # 뒤의 3~5글자입니다. (예: KR1)",
  })
  tagLine: string;

  @Transform(optionalUppercase)
  @IsOptional()
  @IsIn([...RANKED_TIERS], { message: "유효한 최고 티어를 선택해주세요." })
  peakTier?: string;

  @Transform(optionalUppercase)
  @IsOptional()
  @IsIn([...RANKED_DIVISIONS], {
    message: "유효한 최고 티어 디비전을 선택해주세요.",
  })
  peakRank?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  peakLp?: number;

  @IsEnum(Role, { message: "유효한 주 포지션을 선택해주세요." })
  mainRole: Role;

  @IsEnum(Role, { message: "유효한 부 포지션을 선택해주세요." })
  subRole: Role;

  @IsObject()
  championsByRole: {
    [key in Role]?: string[];
  };

  @IsOptional()
  @IsObject()
  roleTiers?: Record<string, { tier?: string; rank?: string; lp?: number }>;
}
