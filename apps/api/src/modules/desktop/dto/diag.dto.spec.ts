import "reflect-metadata";
import { ArgumentMetadata, ValidationPipe } from "@nestjs/common";
import { GLOBAL_VALIDATION_PIPE_OPTIONS } from "../../../common/validation-pipe.options";
import { DesktopDiagDto } from "./diag.dto";

/** 운영과 같은 전역 파이프로 — 앱·웹이 실제로 보내는 묶음이 통과해야 한다(2026-12-11 전엔 전부 400) */
describe("DesktopDiagDto", () => {
  const pipe = new ValidationPipe(GLOBAL_VALIDATION_PIPE_OPTIONS);
  const meta: ArgumentMetadata = { type: "body", metatype: DesktopDiagDto };

  it("앱 본체 측정값 묶음을 받는다", async () => {
    const body = {
      samples: [
        {
          appCpu: 0.8,
          appMB: 38.8,
          game: false,
          gpu3d: null,
          lcu: "Connected",
          phase: "None",
          t: 1796987482,
          ver: "0.1.9",
          wvN: 8,
        },
      ],
    };
    const out = (await pipe.transform(body, meta)) as DesktopDiagDto;
    expect(out.samples).toEqual(body.samples);
  });

  it("웹 화면 측정값 묶음을 받는다", async () => {
    const body = {
      samples: [
        {
          path: "/streaming",
          phase: "ChampSelect",
          focused: true,
          anims: 3,
          videos: 0,
        },
      ],
    };
    const out = (await pipe.transform(body, meta)) as DesktopDiagDto;
    expect(out.samples).toEqual(body.samples);
  });

  it("묶음이 아니면 거절", async () => {
    await expect(pipe.transform({ samples: "x" }, meta)).rejects.toThrow();
  });
});
