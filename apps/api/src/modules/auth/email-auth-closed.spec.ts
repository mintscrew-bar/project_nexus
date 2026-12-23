import "reflect-metadata";
import { PATH_METADATA } from "@nestjs/common/constants";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";

/**
 * 이메일 가입·로그인 API 는 닫혀 있다 (2026-12 전수 점검 H4).
 *
 * 로그인 화면은 Discord 전용인데 `POST /auth/register`·`/auth/login` 이 열려 있었다.
 * 가입 API 는 이메일 소유를 확인하지 않아, 아직 가입하지 않은 사람의 주소로 계정을
 * 먼저 만들어 두면 그 사람이 Discord 로 처음 들어올 때 그 계정에 연결됐다.
 * 이메일 인증 없이 이 경로가 되살아나지 않게 고정한다.
 */
describe("이메일 가입·로그인 API", () => {
  /** 컨트롤러에 선언된 모든 라우트 경로 */
  const routePaths = Object.getOwnPropertyNames(AuthController.prototype)
    .map((name) =>
      Reflect.getMetadata(
        PATH_METADATA,
        (AuthController.prototype as unknown as Record<string, object>)[name],
      ),
    )
    .filter((path): path is string => typeof path === "string");

  it("컨트롤러가 라우트를 읽을 수 있다(검사가 빈 목록을 통과시키지 않게)", () => {
    expect(routePaths).toEqual(expect.arrayContaining(["discord", "refresh"]));
  });

  it.each(["register", "login"])("/auth/%s 라우트가 없다", (path) => {
    expect(routePaths).not.toContain(path);
  });

  it("서비스에도 비밀번호 가입·로그인 진입점이 없다", () => {
    const methods = Object.getOwnPropertyNames(AuthService.prototype);
    expect(methods).not.toContain("register");
    expect(methods).not.toContain("login");
  });
});
