import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

/** 결과창 선수 한 줄 — 앱(nexus-lcu EogPlayer)과 같은 모양 */
export class EogPlayerDto {
  @IsOptional() @IsString() @MaxLength(100) puuid?: string | null;
  @IsOptional() @IsString() @MaxLength(64) gameName?: string | null;
  @IsOptional() @IsString() @MaxLength(16) tagLine?: string | null;
  @IsString() @MaxLength(40) championName!: string;
  @IsInt() @Min(0) @Max(200) kills!: number;
  @IsInt() @Min(0) @Max(200) deaths!: number;
  @IsInt() @Min(0) @Max(200) assists!: number;
  @IsInt() @Min(0) @Max(2_000_000) damageToChampions!: number;
  @IsInt() @Min(0) @Max(200_000) goldEarned!: number;
  @IsInt() @Min(0) @Max(3_000) cs!: number;
  @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) items!: number[];
}

export class EogTeamDto {
  @IsBoolean() isWinning!: boolean;
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => EogPlayerDto)
  players!: EogPlayerDto[];
}

/** 데스크톱 앱이 보내는 게임 종료 결과창 (사설방만) */
export class EogDto {
  @IsInt() gameId!: number;
  @IsInt() @Min(0) @Max(36_000) gameLengthSeconds!: number;
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => EogTeamDto)
  teams!: EogTeamDto[];
}
