import { MatchResultModule } from "./match-result.module";
import { MatchWinnerCorrectionService } from "./match-winner-correction.service";

/**
 * 모듈 연결 누락을 잡는다. 수집 서비스는 승패 대조 서비스를 @Optional 로 받아서,
 * MatchModule 이 이 모듈을 들여오지 않으면 오류 없이 대조만 조용히 빠진다.
 */
describe("MatchResultModule 연결", () => {
  it("승패 정정 서비스를 내보낸다", () => {
    expect(Reflect.getMetadata("exports", MatchResultModule)).toContain(
      MatchWinnerCorrectionService,
    );
  });

  it("경기 모듈(기록 대조)과 관리자 모듈(승패 수정)이 들여온다", async () => {
    const { MatchModule } = await import("../match/match.module");
    const { AdminModule } = await import("../admin/admin.module");
    expect(Reflect.getMetadata("imports", MatchModule)).toContain(
      MatchResultModule,
    );
    expect(Reflect.getMetadata("imports", AdminModule)).toContain(
      MatchResultModule,
    );
  });
});
