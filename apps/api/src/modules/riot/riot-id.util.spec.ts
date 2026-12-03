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

  it("이름 안의 공백은 그대로 둔다", () => {
    expect(stripInvisibleChars("Hide on\u200B bush")).toBe("Hide on bush");
  });
});
