import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { StartVerificationDto } from "./dto/riot-actions.dto";
import { normalizeRiotId, stripInvisibleChars } from "./riot-id.util";

describe("normalizeRiotId", () => {
  it("롤 클라이언트에서 복사할 때 붙는 방향 표시 문자를 걷는다", () => {
    expect(
      normalizeRiotId("\u2066Hide on bush\u2069", "\u2066KR1\u2069"),
    ).toEqual({
      gameName: "Hide on bush",
      tagLine: "KR1",
    });
  });

  it("앞뒤 공백과 태그 앞 # 를 걷는다", () => {
    expect(normalizeRiotId("  페이커 ", " #KR1 ")).toEqual({
      gameName: "페이커",
      tagLine: "KR1",
    });
  });

  it("이름 칸에 '이름#태그'를 통째로 넣으면 나눈다", () => {
    expect(normalizeRiotId("Hide on bush#KR1", "")).toEqual({
      gameName: "Hide on bush",
      tagLine: "KR1",
    });
  });

  it("태그 칸에도 값이 있으면 태그 칸 값을 쓴다", () => {
    expect(normalizeRiotId("Hide on bush#KR1", "KR2")).toEqual({
      gameName: "Hide on bush",
      tagLine: "KR2",
    });
  });

  it("태그 칸에 'Riot ID 전체'를 붙여 넣으면 # 뒤만 태그로 쓴다", () => {
    expect(normalizeRiotId("Hide on bush", "Hide on bush#KR1")).toEqual({
      gameName: "Hide on bush",
      tagLine: "KR1",
    });
  });

  it("이름 칸이 비어 있고 태그 칸에 전체를 넣으면 둘 다 채운다", () => {
    expect(normalizeRiotId("", "Hide on bush#KR1")).toEqual({
      gameName: "Hide on bush",
      tagLine: "KR1",
    });
  });

  it("이름 안의 공백은 그대로 둔다", () => {
    expect(stripInvisibleChars("Hide on\u200B bush")).toBe("Hide on bush");
  });
});

describe("Riot ID 요청 DTO 정리", () => {
  // 전역 ValidationPipe 와 같은 설정으로 변환·검사한다
  const parse = async (body: Record<string, unknown>) => {
    const dto = plainToInstance(StartVerificationDto, body, {
      enableImplicitConversion: true,
    });
    const errors = await validate(dto);
    return { dto, errors };
  };

  it("태그 칸에 Riot ID 전체를 넣어도 정리된 값으로 통과한다", async () => {
    const { dto, errors } = await parse({
      gameName: "Hide on bush",
      tagLine: "Hide on bush#KR1",
    });
    expect(errors).toHaveLength(0);
    expect(dto).toEqual(
      expect.objectContaining({ gameName: "Hide on bush", tagLine: "KR1" }),
    );
  });

  it("정리해도 긴 태그는 한국어 안내로 막는다", async () => {
    const { errors } = await parse({
      gameName: "Hide on bush",
      tagLine: "ABCDEFGHIJK",
    });
    expect(errors[0]?.constraints?.maxLength).toContain("3~5글자");
  });

  it("문자열이 아닌 값은 바꾸지 않고 IsString 으로 막는다", async () => {
    const { errors } = await parse({ gameName: "Hide on bush", tagLine: 123 });
    expect(errors[0]?.property).toBe("tagLine");
    expect(errors[0]?.constraints?.isString).toBeDefined();
  });
});
