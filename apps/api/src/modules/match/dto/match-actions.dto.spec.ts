import "reflect-metadata";
import { BadRequestException, ValidationPipe } from "@nestjs/common";
import { GLOBAL_VALIDATION_PIPE_OPTIONS } from "../../../common/validation-pipe.options";
import { ReportMatchResultDto } from "./match-actions.dto";

/**
 * 클라이언트 payload 는 `matchApi.reportResult` 호출부에서 가져왔다.
 * 클라이언트 타입에는 `statsJson` 이 있지만 실제로는 보내지 않는다(match-store.ts 는
 * `{ winnerId }` 만 보낸다) — 서버 본문 타입에도 없었으므로 DTO 에도 넣지 않는다.
 */
const pipe = new ValidationPipe(GLOBAL_VALIDATION_PIPE_OPTIONS);
const run = (metatype: new () => object, body: unknown) =>
  pipe.transform(body, { type: "body", metatype });
const rejects = (metatype: new () => object, body: unknown) =>
  expect(run(metatype, body)).rejects.toBeInstanceOf(BadRequestException);

describe("ReportMatchResultDto", () => {
  it("클라이언트 payload", () =>
    expect(
      run(ReportMatchResultDto, { winnerId: "cmuon9bzl0001rp1oy3hixflt" }),
    ).resolves.toMatchObject({ winnerId: "cmuon9bzl0001rp1oy3hixflt" }));

  it.each([
    ["없음", {}],
    ["빈 문자열", { winnerId: "" }],
    ["객체 (Prisma 필터 모양)", { winnerId: { not: "" } }],
    ["너무 김", { winnerId: "a".repeat(65) }],
    ["statsJson 같은 여분 키", { winnerId: "t1", statsJson: {} }],
  ])("거부한다: %s", (_n, body) => rejects(ReportMatchResultDto, body));
});
