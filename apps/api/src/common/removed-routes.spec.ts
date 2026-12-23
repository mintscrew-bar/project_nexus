import "reflect-metadata";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import { MatchController } from "../modules/match/match.controller";
import { RoomController } from "../modules/room/room.controller";
import { ReputationController } from "../modules/reputation/reputation.controller";
import { StreamerController } from "../modules/streamer/streamer.controller";

/**
 * 화면이 쓰지 않아 없앤 API 가 되살아나지 않게 고정한다 (2026-12 전수 점검).
 *
 * 화면이 없는 경로는 검증도 없이 공격면으로만 남는다:
 * - 투표(M-M2): 자기 투표 금지·기간 제한이 없어 1표로 MVP·ACE 자동 판정을 덮어썼다
 * - 드래프트 변경 REST(M-R2): 소켓 핸들러의 락·방송을 건너뛰어 한 차례에 두 명을 뽑을 수 있었다
 * - 옛 별점 평가(L-A9): 로그인 없이 평가자 신원을 내줬다
 * - 단일 채널 라이브 조회(L-B3): 아무 채널 ID 로 외부 API 를 대신 부르게 했다
 */

/** 컨트롤러에 선언된 라우트를 "METHOD 경로" 로 모은다 */
const routesOf = (controller: { prototype: object }): string[] => {
  const proto = controller.prototype as Record<string, object>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== "constructor")
    .flatMap((name) => {
      const path = Reflect.getMetadata(PATH_METADATA, proto[name]);
      const method = Reflect.getMetadata(METHOD_METADATA, proto[name]);
      if (typeof path !== "string" || typeof method !== "number") return [];
      return [`${RequestMethod[method]} ${path}`];
    });
};

describe("없앤 API 라우트", () => {
  it.each([
    ["투표 제출", MatchController, "POST :id/vote"],
    ["투표 조회", MatchController, "GET :id/votes"],
    ["드래프트 시작", RoomController, "POST :id/snake-draft/start"],
    ["드래프트 픽", RoomController, "POST :id/snake-draft/pick"],
    ["드래프트 자동픽", RoomController, "POST :id/snake-draft/auto-pick"],
    ["드래프트 완료", RoomController, "POST :id/snake-draft/complete"],
    ["별점 평가 제출", ReputationController, "POST ratings"],
    ["별점 평가 조회", ReputationController, "GET users/:userId/ratings"],
    [
      "단일 채널 라이브 조회",
      StreamerController,
      "GET :platform/:channelId/live",
    ],
  ])("%s 라우트가 없다", (_name, controller, route) => {
    expect(routesOf(controller)).not.toContain(route);
  });

  // 검사가 빈 목록을 통과시키지 않게, 남겨 둔 라우트가 실제로 읽히는지 본다
  it.each([
    [MatchController, "POST :id/result"],
    [RoomController, "GET :id/snake-draft/state"],
    [ReputationController, "GET users/:userId/stats"],
    [StreamerController, "POST admin/refresh"],
  ])("남겨 둔 라우트는 그대로 있다", (controller, route) => {
    expect(routesOf(controller)).toContain(route);
  });
});
