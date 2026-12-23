import { BadRequestException } from "@nestjs/common";
import type { Sharp, SharpOptions } from "sharp";
import { MAX_INPUT_PIXELS, UploadService } from "./upload.service";

// 서비스와 같은 방식으로 불러온다 — sharp 는 `module.exports = Sharp` 형태의 CommonJS 다
type SharpFactory = (
  input?: Buffer | SharpOptions,
  options?: SharpOptions,
) => Sharp;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sharp = require("sharp") as SharpFactory;

/**
 * 이미지 픽셀 한도 (2026-12 전수 점검 H12).
 *
 * 파일 크기 한도(5MB)는 압축된 크기라, 단색 초대형 PNG 는 1MB 도 안 되면서 펼치면
 * 수백 MB 다. 실측: 14000×14000 인터레이스 PNG(0.59MB)를 한도 없이 처리하면 메모리가
 * 625MB 늘었다 — 몇 건이 겹치면 api 컨테이너(1536m)가 내려간다.
 */
describe("UploadService 이미지 픽셀 한도", () => {
  // 생성자는 저장 드라이버 설정을 읽는다 — 변환만 볼 것이므로 건너뛴다
  const service = Object.create(UploadService.prototype) as UploadService;
  const process = (buffer: Buffer) =>
    (service as any).processImage(
      buffer,
      { mime: "image/png", ext: ".png" },
      {},
    ) as Promise<{ buffer: Buffer; mime: string; ext: string }>;
  const solidPng = (width: number, height: number) =>
    sharp({
      create: { width, height, channels: 3, background: "#123456" },
    })
      .png()
      .toBuffer();

  it("한도를 넘는 해상도는 디코딩하지 않고 400 으로 거절한다", async () => {
    // 7000×6000 = 4,200만 픽셀 > 4,000만
    const huge = await solidPng(7000, 6000);
    expect(7000 * 6000).toBeGreaterThan(MAX_INPUT_PIXELS);
    // 파일 크기 한도(5MB)로는 걸러지지 않는다는 것이 문제의 핵심이다
    expect(huge.length).toBeLessThan(5 * 1024 * 1024);

    await expect(process(huge)).rejects.toThrow(BadRequestException);
    await expect(process(huge)).rejects.toThrow(/해상도가 너무 큽니다/);
  }, 30_000);

  it("한도 안의 이미지는 평소처럼 webp 로 변환한다", async () => {
    const result = await process(await solidPng(1200, 800));

    expect(result.mime).toBe("image/webp");
    const meta = await sharp(result.buffer).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(1200);
  });

  it("깨진 파일도 500 이 아니라 400 으로 돌려준다", async () => {
    // PNG 서명만 있고 내용이 없는 파일
    const broken = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(64),
    ]);

    await expect(process(broken)).rejects.toThrow(BadRequestException);
  });
});
