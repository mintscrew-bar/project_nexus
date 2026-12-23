import "reflect-metadata";
import { RequestMethod } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ReputationController } from "./reputation.controller";

/**
 * 평판 컨트롤러에 관리용 옛 경로가 되살아나지 않게 지킨다.
 *
 * 2026-12 보안 점검에서 지운 경로들이다.
 * - 신고 상세·유저별 신고 목록: 로그인만 하면 누구나 남이 받은 신고와 **신고자 이름**을 봤다.
 * - 정지·정지 해제: 중재자도 관리자를 정지할 수 있었고 감사 로그가 남지 않았다.
 * - 신고 목록·상태 변경·신고 통계: 관리 화면은 /admin 쪽(역할 확인 + 감사 로그)을 쓴다.
 * 신고 처리와 정지는 /admin 경로로만 한다.
 */

const METHOD_NAMES: Record<number, string> = {
  [RequestMethod.GET]: "GET",
  [RequestMethod.POST]: "POST",
  [RequestMethod.PUT]: "PUT",
  [RequestMethod.PATCH]: "PATCH",
  [RequestMethod.DELETE]: "DELETE",
};

/** 컨트롤러에 등록된 경로를 "메서드 경로" 문자열로 모은다 */
function routesOf(controller: any): string[] {
  const proto = controller.prototype;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== "constructor")
    .map((name) => proto[name])
    .filter((fn) => Reflect.hasMetadata(PATH_METADATA, fn))
    .map(
      (fn) =>
        `${METHOD_NAMES[Reflect.getMetadata(METHOD_METADATA, fn)]} ${Reflect.getMetadata(PATH_METADATA, fn)}`,
    );
}

describe("평판 컨트롤러 경로", () => {
  const routes = routesOf(ReputationController);

  it.each([
    "GET reports/:id",
    "GET users/:userId/reports",
    "GET reports",
    "PUT reports/:id/status",
    "POST users/:userId/ban",
    "POST users/:userId/unban",
    "GET stats",
  ])("관리용 옛 경로 %s 는 없다", (route) => {
    expect(routes).not.toContain(route);
  });

  // 옛 별점 평가 — 경기 뒤 평가가 칭찬으로 바뀌어 화면이 쓰지 않는다(전수 점검 L-A9).
  // 예전에는 이 둘을 아래 "웹이 쓰는 경로"에 적어 두었지만, 호출 함수만 남아 있었고
  // 부르는 화면은 없었다.
  it.each(["POST ratings", "GET users/:userId/ratings"])(
    "옛 별점 평가 경로 %s 는 없다",
    (route) => {
      expect(routes).not.toContain(route);
    },
  );

  it("웹이 쓰는 경로는 남아 있다", () => {
    expect(routes).toEqual(
      expect.arrayContaining([
        "GET commendations/pending",
        "POST commendations",
        "GET users/:userId/stats",
        "POST reports",
      ]),
    );
  });
});
