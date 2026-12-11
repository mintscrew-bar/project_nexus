import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { DesktopDiagService, sanitizeDiagSample } from "./desktop-diag.service";
import { DesktopDiagDto } from "./dto/diag.dto";

/** 앱 진단 기록(2026-12-11) — 받은 측정값을 서버 로그 한 줄씩으로 남긴다(DB 에 쓰지 않음) */
describe("DesktopDiagService", () => {
  it("측정값 하나를 한 줄로 남긴다 — 출처·사용자 앞 8자·값", () => {
    const service = new DesktopDiagService();
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    service.record("app", "user-1234567890", [
      { phase: "InProgress", appCpu: 1.5 },
      { phase: "InProgress", appCpu: 2 },
    ]);
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[0][0]).toBe(
      '[desktop-diag] app u=user-123 {"phase":"InProgress","appCpu":1.5}',
    );
    log.mockRestore();
  });

  it("값은 숫자·참거짓·짧은 글자·null 만 남긴다", () => {
    expect(
      sanitizeDiagSample({
        ok: 1,
        flag: true,
        nil: null,
        text: "a".repeat(200),
        nested: { x: 1 },
        list: [1, 2],
        nan: Number.NaN,
      }),
    ).toEqual({ ok: 1, flag: true, nil: null, text: "a".repeat(80) });
  });

  it("이름이 이상한 칸과 30칸 넘는 칸은 버린다", () => {
    const many = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`k${i}`, i]),
    );
    const out = sanitizeDiagSample({
      ...many,
      "bad key": 1,
      ["x".repeat(30)]: 1,
    });
    expect(Object.keys(out)).toHaveLength(30);
    expect(out).not.toHaveProperty("bad key");
  });

  it("줄바꿈이 섞인 글자는 한 줄로 — 로그 줄을 가짜로 끼워 넣지 못하게", () => {
    expect(sanitizeDiagSample({ path: "/a\n[desktop-diag] fake" })).toEqual({
      path: "/a [desktop-diag] fake",
    });
  });
});

describe("DesktopDiagDto", () => {
  const check = (body: unknown) =>
    validateSync(plainToInstance(DesktopDiagDto, body) as object);

  it("측정값 배열을 받는다", () => {
    expect(check({ samples: [{ a: 1 }] })).toHaveLength(0);
  });

  it("한 번에 20개 넘게는 받지 않는다", () => {
    expect(
      check({ samples: Array.from({ length: 21 }, () => ({ a: 1 })) }),
    ).not.toHaveLength(0);
  });

  it("배열이 아니거나 객체가 아닌 칸은 거절", () => {
    expect(check({ samples: "x" })).not.toHaveLength(0);
    expect(check({ samples: [1] })).not.toHaveLength(0);
  });
});
