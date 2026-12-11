import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateNested,
} from "class-validator";
import { KeepRaw } from "../../../common/keep-raw.decorator";

const PHASES = [
  "PLANNING",
  "BAN_PICK",
  "FINALIZATION",
  "GAME_STARTING",
  "ENDED",
] as const;
const MAX_CHAMPION_ID = 100_000;

/** 밴 5칸 — 챔피언 숫자 id 또는 빈 칸 null */
export function isBanSlots(value: unknown): value is (number | null)[] {
  return (
    Array.isArray(value) &&
    value.length <= 5 &&
    value.every(
      (v) =>
        v === null ||
        (typeof v === "number" &&
          Number.isInteger(v) &&
          v > 0 &&
          v <= MAX_CHAMPION_ID),
    )
  );
}
const IsBanSlots = () =>
  ValidateBy({
    name: "isBanSlots",
    validator: {
      validate: (value) => isBanSlots(value),
      defaultMessage: () => "bans 는 챔피언 번호 또는 null, 5칸까지입니다",
    },
  });

/** 밴픽 한 칸(선수) — 앱(nexus-lcu LiveDraftPlayer)과 같은 모양 */
export class LiveDraftPlayerDto {
  @IsInt() @Min(0) @Max(99) cellId!: number;
  // 계정 정보는 사설방이고 이름이 보이는 칸만 온다 — 그 밖엔 null
  @IsOptional() @IsString() @MaxLength(100) puuid?: string | null;
  @IsOptional() @IsString() @MaxLength(64) gameName?: string | null;
  @IsOptional() @IsString() @MaxLength(16) tagLine?: string | null;
  @IsOptional() @IsString() @MaxLength(16) position?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_CHAMPION_ID) championId?:
    number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_CHAMPION_ID) intentId?: number | null;
  // 전역 변환이 "false" 를 true 로 바꾸지 않게 원래 값 그대로 검사한다
  @KeepRaw() @IsBoolean() isActing!: boolean;
}

export class LiveDraftSideDto {
  // 빈 칸(null)이 섞인 숫자 배열 — 전역 암묵 변환을 건너뛰고 받은 그대로 검사한다
  @KeepRaw() @IsBanSlots() bans!: (number | null)[];
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => LiveDraftPlayerDto)
  players!: LiveDraftPlayerDto[];
}

/** 데스크톱 앱이 보내는 롤 챔피언 선택 상태(사설방만) — 방송 밴픽 오버레이용 */
export class LiveDraftDto {
  @IsIn(PHASES) phase!: (typeof PHASES)[number];
  // 계획 단계는 길 수 있다 — 넉넉히 받고 서버가 0 아래로는 자른다
  @IsInt() @Min(-600_000) @Max(3_600_000) timeLeftMs!: number;
  @IsInt() @Min(0) sentAt!: number;
  @IsOptional() @IsIn(["blue", "red"]) actingSide?: "blue" | "red" | null;
  @IsOptional() @IsIn(["ban", "pick"]) actingType?: "ban" | "pick" | null;
  @ValidateNested() @Type(() => LiveDraftSideDto) blue!: LiveDraftSideDto;
  @ValidateNested() @Type(() => LiveDraftSideDto) red!: LiveDraftSideDto;
}
