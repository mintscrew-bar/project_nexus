import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsOptional, ValidateNested } from "class-validator";
import { KeepRaw } from "../../../common/keep-raw.decorator";

/** 앱이 알리는 롤 활동 — 친구창 「밴픽 중 · 게임 중 · 사설방」 */
export class LolActivityDto {
  @IsIn(["champSelect", "inGame"])
  kind!: "champSelect" | "inGame";

  // 전역 변환이 "false" 를 true 로 바꾸지 않게 원래 값 그대로 검사한다
  @KeepRaw()
  @IsBoolean()
  custom!: boolean;
}

/** POST /desktop/presence — lol 이 null 이면 활동 없음(로비·롤 꺼짐) */
export class DesktopPresenceDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => LolActivityDto)
  lol!: LolActivityDto | null;
}
