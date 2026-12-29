import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsInt,
  Min,
  Max,
  IsEnum,
  IsBoolean,
  IsISO8601,
} from "class-validator";
import { Transform } from "class-transformer";
import {
  TeamMode,
  TeamCaptainSelection,
  BracketType,
  GameTitle,
} from "@nexus/database";
import { stripAllHtml } from "@/common/utils/sanitize";
import { KeepRaw } from "../../../common/keep-raw.decorator";
import { IsActiveGameTitle } from "../../../common/dto/active-game-title";

/**
 * 내전방 생성 DTO
 */
export class CreateRoomDto {
  // 지금은 쓰지 않는 값이다(라운드 수·진행시간). 열려 있는 옛 화면이 방 생성·설정 저장 때
  // 함께 보내는데, DTO 에 없으면 요청 전체가 400 이 된다. 그래서 받아서 버린다.
  // 화면이 더는 안 보내게 된 뒤 배포에서 지운다.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  battleRoyaleRounds?: number;
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(360)
  killMatchDurationMinutes?: number;
  /** 방 이름은 플레인 텍스트만 허용 (모든 HTML 태그 제거) */
  @Transform(({ value }) => stripAllHtml(value))
  @IsString()
  @IsNotEmpty({ message: "방 이름을 입력해주세요." })
  @MaxLength(50, { message: "방 이름은 50자를 초과할 수 없습니다." })
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  password?: string;

  /**
   * 어떤 게임의 내전인지. 생략하면 롤이다.
   * 정원·팀 수·고를 수 있는 팀 편성 방식이 이 값에 따라 갈린다.
   */
  @IsOptional()
  @IsActiveGameTitle()
  gameTitle?: GameTitle;

  @IsInt()
  // 게임마다 정원이 다르다. 실제 검증은 정원표(`isValidRoomSize`)가 하고
  // 여기서는 범위만 막는다.
  @Min(6, { message: "최소 6명 이상이어야 합니다." })
  @Max(100, { message: "정원이 너무 많습니다." })
  maxParticipants: number;

  @IsEnum(TeamMode, { message: "유효한 팀 모드를 선택해주세요." })
  teamMode: TeamMode;

  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  allowSpectators?: boolean;

  /** 대기실에서 방장이 나가면 방장을 넘기지 않고 방을 해산한다. */
  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  closeOnHostLeave?: boolean;

  /** 진영을 동전 던지기로 정한다(끄면 가위바위보). */
  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  coinFlipSide?: boolean;

  /**
   * 스트리머 모드 — 경기 승패를 방장(스트리머)만 보고한다.
   * 인증된 스트리머가 아니면 방 생성 단계에서 거절한다(room.service).
   */
  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  streamerMode?: boolean;

  /**
   * 방장이 선수 슬롯을 차지하지 않고 운영자(관전자)로 방을 진행할지 여부.
   * 방장 권한은 Room.hostId가 소유하므로 참가 역할과 독립적이다.
   */
  @IsOptional()
  @KeepRaw()
  @IsBoolean()
  hostAsSpectator?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  discordGuildId?: string;

  /**
   * 예고제: 내전 예정 시각(ISO 8601).
   * 없으면 지금 바로 여는 방이다. 과거 시각·너무 먼 미래는 room.service에서 거른다.
   */
  @IsOptional()
  @IsISO8601()
  scheduledAt?: string;

  // ── Auction 설정 ──
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(10000)
  startingPoints?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  minBidIncrement?: number;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(120)
  bidTimeLimit?: number;

  // ── Snake Draft 설정 ──
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(120)
  pickTimeLimit?: number;

  @IsOptional()
  @IsEnum(TeamCaptainSelection)
  captainSelection?: TeamCaptainSelection;

  // ── 토너먼트 설정 ──
  @IsOptional()
  @IsEnum(BracketType)
  bracketFormat?: BracketType;

  /**
   * 다전제 프리셋 키. 팀 수마다 고를 수 있는 값이 다르므로
   * 실제 유효성은 maxParticipants와 함께 room.service에서 검증한다.
   */
  @IsOptional()
  @IsString()
  @MaxLength(32)
  seriesPreset?: string;
}
