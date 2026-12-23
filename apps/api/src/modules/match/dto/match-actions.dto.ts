import { IsNotEmpty, IsString, MaxLength } from "class-validator";
import { KeepRaw } from "../../../common/keep-raw.decorator";

/**
 * 매치 컨트롤러의 인라인 `@Body()` 타입을 DTO 로 옮긴 것.
 * 식별자 상한 64 는 소켓 페이로드 검증(`isWsId`)과 맞췄다.
 */

/** POST :id/result — 클라이언트(`matchApi.reportResult`)는 winnerId 만 보낸다 */
export class ReportMatchResultDto {
  @KeepRaw()
  @IsString()
  @IsNotEmpty({ message: "승리 팀을 지정해주세요." })
  @MaxLength(64, { message: "winnerId 형식이 올바르지 않습니다." })
  winnerId!: string;
}
