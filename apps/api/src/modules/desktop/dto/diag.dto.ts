import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsObject } from "class-validator";

/**
 * POST /desktop/diag/{web,app} — 앱 진단 측정값 묶음(2026-12-11, 「앱 켜고 랭크 하면 게임이 느리다」 조사용).
 * 칸 이름·값은 서버가 걸러서 로그로만 남긴다(sanitizeDiagSample).
 */
export class DesktopDiagDto {
  @IsArray()
  @ArrayMaxSize(20)
  @IsObject({ each: true })
  // 칸 이름이 정해지지 않은 객체 묶음 — 원소 타입을 적지 않으면 전역 파이프의 암묵 변환
  // (enableImplicitConversion)이 객체마다 빈 배열로 바꿔 「each value must be an object」로 전부 400 이었다(12-11).
  @Type(() => Object)
  samples!: Record<string, unknown>[];
}
