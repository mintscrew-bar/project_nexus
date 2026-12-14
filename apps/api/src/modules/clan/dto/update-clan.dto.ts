import {
  IsString,
  MaxLength,
  IsOptional,
  IsBoolean,
  IsInt,
  IsArray,
  IsIn,
  Matches,
  Min,
  Max,
} from "class-validator";
import { Transform } from "class-transformer";
import { stripAllHtml } from "@/common/utils/sanitize";
import { CLAN_RECRUIT_ROLES, CLAN_ACCENT_COLOR_REGEX } from "./create-clan.dto";
import { KeepRaw } from "../../../common/keep-raw.decorator";

/**
 * 클랜 정보 수정 DTO
 */
export class UpdateClanDto {
  // 이름·설명은 만들 때(CreateClanDto)와 같이 플레인 텍스트만 — 수정에서만 빠져 있어
  // `</script><script>…` 가 그대로 저장됐다(2026-12 보안 점검, update-clan.dto.spec).
  @IsOptional()
  @Transform(({ value }) => stripAllHtml(value))
  @IsString()
  @MaxLength(50, { message: "클랜 이름은 50자를 초과할 수 없습니다." })
  name?: string;

  @IsOptional()
  @Transform(({ value }) => stripAllHtml(value))
  @IsString()
  @MaxLength(500, { message: "클랜 설명은 500자를 초과할 수 없습니다." })
  description?: string;

  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  isRecruiting?: boolean;

  @IsOptional()
  @IsString()
  minTier?: string;

  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  officerCanManageSettings?: boolean;

  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  officerCanManageMembers?: boolean;

  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  officerCanManageAnnouncements?: boolean;

  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  officerCanManageInvitations?: boolean;

  @IsOptional()
  @IsInt({ message: "클랜 정원은 정수여야 합니다." })
  @Min(2, { message: "클랜 정원은 최소 2명이어야 합니다." })
  @Max(100, { message: "클랜 정원은 최대 100명까지 가능합니다." })
  maxMembers?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  discord?: string | null;

  /** 클랜 로고 이미지 URL */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  logo?: string;

  /** 상세 페이지 히어로 배너 이미지 URL */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  banner?: string;

  /** 클랜 대표색 (#RRGGBB) */
  @IsOptional()
  @IsString()
  @Matches(CLAN_ACCENT_COLOR_REGEX, {
    message: "대표색은 #RRGGBB 형식이어야 합니다.",
  })
  accentColor?: string;

  /** 모집 중인 포지션 목록 */
  @IsOptional()
  @IsArray()
  @IsIn(CLAN_RECRUIT_ROLES, {
    each: true,
    message: "모집 포지션 값이 올바르지 않습니다.",
  })
  recruitRoles?: string[];
}
