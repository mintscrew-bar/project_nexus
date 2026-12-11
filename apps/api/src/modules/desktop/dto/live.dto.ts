import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { KeepRaw } from "../../../common/keep-raw.decorator";

/** 아이콘 이름 — Data Dragon id(영문·숫자)만. 오버레이가 이미지 주소에 그대로 넣는다 */
const ICON_KEY = /^[A-Za-z0-9_]{1,40}$/;
const DRAGONS = [
  "Fire",
  "Water",
  "Earth",
  "Air",
  "Hextech",
  "Chemtech",
  "Elder",
] as const;

/** 선수 한 줄 — 앱(nexus-lcu LivePlayer)과 같은 모양 */
export class LiveGamePlayerDto {
  @IsOptional() @IsString() @MaxLength(64) gameName?: string | null;
  @IsOptional() @IsString() @MaxLength(16) tagLine?: string | null;
  @IsString() @Matches(ICON_KEY) champion!: string;
  @IsOptional() @IsString() @MaxLength(16) position?: string | null;
  @IsInt() @Min(0) @Max(30) level!: number;
  @IsInt() @Min(0) @Max(500) kills!: number;
  @IsInt() @Min(0) @Max(500) deaths!: number;
  @IsInt() @Min(0) @Max(500) assists!: number;
  @IsInt() @Min(0) @Max(5_000) cs!: number;
  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(1_000_000, { each: true })
  items!: number[];
  @IsArray()
  @ArrayMaxSize(2)
  @IsString({ each: true })
  @Matches(ICON_KEY, { each: true })
  spells!: string[];
  // 전역 변환이 "false" 를 true 로 바꾸지 않게 원래 값 그대로 검사한다
  @KeepRaw() @IsBoolean() isDead!: boolean;
  @IsNumber() @Min(0) @Max(600) respawnTimer!: number;
}

export class LiveGameTeamDto {
  @IsInt() @Min(0) @Max(1_000) kills!: number;
  @IsInt() @Min(0) @Max(30) towers!: number;
  @IsArray()
  @ArrayMaxSize(12)
  @IsIn(DRAGONS, { each: true })
  dragons!: string[];
  @IsInt() @Min(0) @Max(20) barons!: number;
  @IsInt() @Min(0) @Max(20) heralds!: number;
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => LiveGamePlayerDto)
  players!: LiveGamePlayerDto[];
}

export class LiveGameBuffDto {
  @IsIn(["baron", "elder"]) kind!: "baron" | "elder";
  @IsIn(["blue", "red"]) side!: "blue" | "red";
  @IsNumber() @Min(0) @Max(20_000) startedAt!: number;
  @IsNumber() @Min(0) @Max(20_000) endsAt!: number;
}

/** 데스크톱 앱이 사설방 게임을 관전 중일 때 1초마다 보내는 실시간 경기 상태 */
export class LiveGameDto {
  @IsNumber() @Min(0) @Max(20_000) gameTime!: number;
  // 앱은 관전 중일 때만 보낸다 — 플레이 중 값이 오면 서비스가 버린다
  @KeepRaw() @IsBoolean() spectating!: boolean;
  @IsInt() @Min(0) sentAt!: number;
  @ValidateNested() @Type(() => LiveGameTeamDto) blue!: LiveGameTeamDto;
  @ValidateNested() @Type(() => LiveGameTeamDto) red!: LiveGameTeamDto;
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => LiveGameBuffDto)
  buffs!: LiveGameBuffDto[];
}
