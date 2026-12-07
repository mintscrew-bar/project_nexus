import { IsString, MaxLength, MinLength } from "class-validator";

/** PC 열쇠 발급 요청 — 앱이 알려 주는 PC 이름·앱 버전 */
export class IssueDesktopDeviceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  name!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(32)
  appVersion!: string;
}
