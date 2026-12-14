import "reflect-metadata";
import { PubgModule } from "./pubg.module";
import { ScrimModule } from "../scrim/scrim.module";
import { KillMatchCollectorService } from "../scrim/kill-match-collector.service";

/**
 * 배그 분리 1단계(2026-12-14) — 배그 HTTP 경로를 닫고 자동 수집을 멈춘다.
 *
 * 화면에서 배그로 가는 길은 막았지만 `/api/pubg/*`·`/api/rooms/:id/scrim/*` 이 살아
 * 있으면 직접 호출로 배그 계정 등록(PUBG API 호출)과 스크림 진행이 계속된다.
 * 서비스는 디스코드 모듈이 아직 쓰므로 남기고, 경로(컨트롤러)만 등록에서 뺀다.
 * 2단계에서 두 모듈은 통째로 지워지고 이 테스트도 같이 사라진다.
 */
describe("배그 1단계 — 경로와 자동 수집", () => {
  it("배그·스크림 HTTP 경로를 등록하지 않는다", () => {
    expect(Reflect.getMetadata("controllers", PubgModule) ?? []).toEqual([]);
    expect(Reflect.getMetadata("controllers", ScrimModule) ?? []).toEqual([]);
  });

  it("킬내기 수집 주기는 아무것도 하지 않는다", async () => {
    const redis = { acquireLock: jest.fn() };
    const prisma = { room: { findMany: jest.fn() } };
    const service = new KillMatchCollectorService(
      prisma as never,
      redis as never,
      { isEnabled: true } as never,
      { get: () => undefined } as never,
    );

    await service.tick();

    expect(redis.acquireLock).not.toHaveBeenCalled();
    expect(prisma.room.findMany).not.toHaveBeenCalled();
  });
});
