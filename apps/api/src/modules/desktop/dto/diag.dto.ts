import { ArrayMaxSize, IsArray, IsObject } from "class-validator";

/**
 * POST /desktop/diag/{web,app} — 앱 진단 측정값 묶음(2026-12-11, 「앱 켜고 랭크 하면 게임이 느리다」 조사용).
 * 칸 이름·값은 서버가 걸러서 로그로만 남긴다(sanitizeDiagSample).
 */
export class DesktopDiagDto {
  @IsArray()
  @ArrayMaxSize(20)
  @IsObject({ each: true })
  samples!: Record<string, unknown>[];
}
