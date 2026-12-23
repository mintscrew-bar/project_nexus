import { BadRequestException, Injectable } from "@nestjs/common";
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { randomUUID } from "crypto";
import { dirname, join, posix } from "path";
import { mkdir, unlink, writeFile } from "fs/promises";
import type { Sharp, SharpOptions } from "sharp";

// sharp는 런타임에 `module.exports = Sharp` 형태의 CommonJS로 로드되지만,
// TS는 패키지의 ESM 선언(dist/index.d.mts)을 집어 default export가 있는 것처럼 취급한다.
// tsconfig에 esModuleInterop이 없어 `import sharp from "sharp"`는 `sharp_1.default`로
// 컴파일되고, 실제 모듈에는 `.default`가 없어 런타임에 undefined가 된다.
// 따라서 런타임 실체를 직접 require하고 타입만 명시한다.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sharp = require("sharp") as (
  input?: Buffer,
  options?: SharpOptions,
) => Sharp;

type UploadDriver = "local" | "r2";

interface DetectedImageType {
  mime: string;
  ext: ".jpg" | ".png" | ".gif" | ".webp";
}

export interface UploadImageOptions {
  directory?: string;
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  fit?: "inside" | "cover";
}

/** 이미지 포맷 매직 바이트 시그니처 목록 */
const IMAGE_SIGNATURES: Array<
  DetectedImageType & { bytes: number[]; offset?: number }
> = [
  // JPEG: FF D8 FF
  { mime: "image/jpeg", ext: ".jpg", bytes: [0xff, 0xd8, 0xff] },
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  {
    mime: "image/png",
    ext: ".png",
    bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  },
  // GIF87a / GIF89a: 47 49 46 38
  { mime: "image/gif", ext: ".gif", bytes: [0x47, 0x49, 0x46, 0x38] },
  // WebP: "RIFF" 4바이트 + 4바이트 크기 + "WEBP"
  {
    mime: "image/webp",
    ext: ".webp",
    bytes: [0x57, 0x45, 0x42, 0x50],
    offset: 8,
  },
];

/**
 * 디코딩을 허용하는 최대 픽셀 수(가로×세로). 8000×5000 정도까지 받는다.
 * 4천만 픽셀 RGBA 는 펼쳐서 약 160MB 다 — api 컨테이너 한도(1536m) 안에서
 * 동시에 몇 장을 처리해도 버틴다.
 */
export const MAX_INPUT_PIXELS = 40_000_000;

/**
 * 업로드 라우트 공통 요청 제한 — 회원 한 명이 1분에 10번까지.
 * 전역 제한(분당 100회)만으로는 이미지 디코딩·변환이 분당 100번 돌 수 있다.
 */
export const UPLOAD_THROTTLE = { default: { limit: 10, ttl: 60_000 } };

/** 글 하나에 그림을 여러 장 붙이는 곳(커뮤니티 본문)용 — 1분에 30번까지 */
export const UPLOAD_THROTTLE_BULK = { default: { limit: 30, ttl: 60_000 } };

@Injectable()
export class UploadService {
  private readonly uploadDir = join(__dirname, "..", "..", "..", "uploads");
  private readonly driver = this.resolveDriver();
  private readonly publicBaseUrl = this.normalizeBaseUrl(
    process.env.UPLOAD_PUBLIC_BASE_URL ||
      process.env.R2_PUBLIC_BASE_URL ||
      process.env.NEXT_PUBLIC_UPLOADS_BASE_URL ||
      "",
  );
  private s3Client: S3Client | null = null;

  getFilePath(filename: string): string {
    return join(this.uploadDir, this.normalizeKey(filename));
  }

  getFileUrl(filename: string): string {
    return this.toPublicUrl(this.normalizeKey(filename));
  }

  isManagedUrl(url: string): boolean {
    if (!url) return false;
    if (url.startsWith("/uploads/")) return true;
    if (!this.publicBaseUrl) return false;
    return (
      url === this.publicBaseUrl || url.startsWith(`${this.publicBaseUrl}/`)
    );
  }

  /**
   * 업로드 이미지를 검증한 뒤 리사이즈/압축하여 저장하고 공개 URL을 반환한다.
   * JPEG/PNG/WebP는 WebP로 변환해 용량을 줄인다. GIF는 애니메이션 보존을 위해 원본을 유지한다.
   */
  async uploadImage(
    file: Express.Multer.File,
    options: UploadImageOptions = {},
  ): Promise<string> {
    const detected = this.detectImageType(file);
    const processed = await this.processImage(file.buffer, detected, options);
    const key = this.createObjectKey(
      options.directory ?? "uploads",
      processed.ext,
    );

    if (this.driver === "r2") {
      await this.putR2Object(key, processed.buffer, processed.mime);
    } else {
      await this.writeLocalObject(key, processed.buffer);
    }

    return this.toPublicUrl(key);
  }

  /**
   * 클라이언트가 선언한 MIME 타입(Content-Type 헤더)은 위조가 쉬우므로
   * 파일 첫 12바이트를 읽어 허용된 이미지 시그니처와 비교한다.
   */
  async validateMimeType(file: Express.Multer.File): Promise<void> {
    this.detectImageType(file);
  }

  async deleteFile(filenameOrUrl: string): Promise<void> {
    const key = this.normalizeKey(filenameOrUrl);

    if (this.driver === "r2") {
      await this.getR2Client()
        .send(
          new DeleteObjectCommand({
            Bucket: this.requiredEnv("R2_BUCKET"),
            Key: key,
          }),
        )
        .catch(() => null);
      return;
    }

    await unlink(this.getFilePath(key)).catch(() => null);
  }

  private async processImage(
    input: Buffer,
    detected: DetectedImageType,
    options: UploadImageOptions,
  ): Promise<{ buffer: Buffer; mime: string; ext: ".gif" | ".webp" }> {
    if (detected.mime === "image/gif") {
      return { buffer: input, mime: "image/gif", ext: ".gif" };
    }

    const maxWidth = options.maxWidth ?? 2000;
    const maxHeight = options.maxHeight ?? 2000;
    const quality = options.quality ?? 82;
    const fit = options.fit ?? "inside";

    // 픽셀 한도를 반드시 건다. 파일 크기(5MB)는 "압축된" 크기라, 단색 초대형 PNG 처럼
    // 몇 MB 짜리 파일이 펼치면 1GB 가까이 될 수 있다. sharp 기본 한도(약 2.68억 픽셀)는
    // 그걸 그대로 디코딩해 API 프로세스가 메모리 부족으로 내려갔다(2026-12 전수 점검 H12).
    let buffer: Buffer;
    try {
      buffer = await sharp(input, {
        failOn: "none",
        limitInputPixels: MAX_INPUT_PIXELS,
      })
        .rotate()
        .resize({
          width: maxWidth,
          height: maxHeight,
          fit,
          withoutEnlargement: true,
        })
        .webp({ quality, effort: 4 })
        .toBuffer();
    } catch (error) {
      // 한도 초과·깨진 파일 모두 여기로 온다. 사용자 입력 문제이므로 500 이 아니라 400.
      const message = (error as Error)?.message ?? "";
      if (/pixel limit/i.test(message)) {
        throw new BadRequestException(
          "이미지 해상도가 너무 큽니다. 가로×세로 4천만 픽셀 이하로 줄여서 올려 주세요.",
        );
      }
      throw new BadRequestException(
        "이미지를 처리하지 못했습니다. 파일이 손상되지 않았는지 확인해 주세요.",
      );
    }

    return { buffer, mime: "image/webp", ext: ".webp" };
  }

  private detectImageType(file: Express.Multer.File): DetectedImageType {
    if (!file?.buffer || file.buffer.length < 12) {
      throw new BadRequestException("이미지 파일이 올바르지 않습니다.");
    }

    const detected = IMAGE_SIGNATURES.find(({ bytes, offset = 0 }) =>
      bytes.every((b, i) => file.buffer[offset + i] === b),
    );

    if (!detected) {
      throw new BadRequestException(
        "지원하지 않는 이미지 형식입니다. (JPEG, PNG, GIF, WebP만 허용)",
      );
    }

    return { mime: detected.mime, ext: detected.ext };
  }

  /** 방송 전환용 WebM. 이미지 업로드와 같은 저장 드라이버를 사용한다. */
  async uploadBroadcastTransition(file: Express.Multer.File): Promise<string> {
    const data = file?.buffer;
    if (
      !data ||
      data.length < 16 ||
      data.length > 20 * 1024 * 1024 ||
      data.readUInt32BE(0) !== 0x1a45dfa3 ||
      !data.subarray(0, 4096).includes(Buffer.from("webm"))
    ) {
      throw new BadRequestException(
        "20MB 이하 WebM 영상만 업로드할 수 있습니다.",
      );
    }
    const key = this.createObjectKey("broadcast-transitions", ".webm");
    if (this.driver === "r2") await this.putR2Object(key, data, "video/webm");
    else await this.writeLocalObject(key, data);
    return this.toPublicUrl(key);
  }

  /**
   * 상점 상품 파일 (관리자 상점 관리 2단계) — 다 만들어 온 파일을 손대지 않고 그대로 올린다.
   * 투명 영상(VP9+알파)·투명 WebP 를 다시 인코딩하면 알파가 깨지므로 변환하지 않는다.
   * 형식은 선언된 MIME 이 아니라 파일 첫 바이트로 가린다.
   * - video: WebM(EBML) 20MB · mp4: MP4(ftyp) 20MB · image: WebP·PNG 5MB
   */
  async uploadCosmeticMedia(
    file: Express.Multer.File,
    kind: "video" | "mp4" | "image",
  ): Promise<string> {
    const data = file?.buffer;
    const MB = 1024 * 1024;
    const fail = (msg: string): never => {
      throw new BadRequestException(msg);
    };
    if (!data || data.length < 16) fail("빈 파일이에요.");
    let ext: ".webm" | ".mp4" | ".webp" | ".png";
    let mime: string;
    if (kind === "video") {
      if (data.length > 20 * MB) fail("영상은 20MB 이하만 올릴 수 있어요.");
      if (data.readUInt32BE(0) !== 0x1a45dfa3) fail("WebM 영상이 아니에요.");
      ext = ".webm";
      mime = "video/webm";
    } else if (kind === "mp4") {
      if (data.length > 20 * MB) fail("영상은 20MB 이하만 올릴 수 있어요.");
      if (data.subarray(4, 8).toString("latin1") !== "ftyp")
        fail("MP4 영상이 아니에요.");
      ext = ".mp4";
      mime = "video/mp4";
    } else {
      if (data.length > 5 * MB) fail("그림은 5MB 이하만 올릴 수 있어요.");
      const isWebp =
        data.subarray(0, 4).toString("latin1") === "RIFF" &&
        data.subarray(8, 12).toString("latin1") === "WEBP";
      const isPng = data.readUInt32BE(0) === 0x89504e47;
      if (!isWebp && !isPng) fail("WebP·PNG 그림만 올릴 수 있어요.");
      ext = isWebp ? ".webp" : ".png";
      mime = isWebp ? "image/webp" : "image/png";
    }
    const key = this.createObjectKey("cosmetics", ext!);
    if (this.driver === "r2") await this.putR2Object(key, data, mime!);
    else await this.writeLocalObject(key, data);
    return this.toPublicUrl(key);
  }

  /** 우리가 올린 상점 상품 파일 주소인가 — 아무 바깥 주소나 상품 그림으로 박히지 않게 */
  isOwnCosmeticUrl(url: string): boolean {
    const base = this.driver === "r2" ? `${this.publicBaseUrl}/` : "/uploads/";
    return (
      !!url &&
      url.startsWith(`${base}cosmetics/`) &&
      !url.includes("..") &&
      /^[\w\-./:]+$/.test(url)
    );
  }

  private createObjectKey(
    directory: string,
    ext: ".gif" | ".webp" | ".webm" | ".mp4" | ".png",
  ): string {
    const now = new Date();
    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, "0");
    const safeDirectory =
      this.normalizeKey(directory).replace(/^uploads\/?/, "") || "uploads";
    return this.normalizeKey(
      `${safeDirectory}/${year}/${month}/${randomUUID()}${ext}`,
    );
  }

  private async writeLocalObject(key: string, buffer: Buffer) {
    const filePath = this.getFilePath(key);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, buffer);
  }

  private async putR2Object(key: string, buffer: Buffer, contentType: string) {
    await this.getR2Client().send(
      new PutObjectCommand({
        Bucket: this.requiredEnv("R2_BUCKET"),
        Key: key,
        Body: buffer,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
  }

  private getR2Client(): S3Client {
    if (this.s3Client) return this.s3Client;

    const endpoint =
      process.env.R2_ENDPOINT ||
      `https://${this.requiredEnv("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`;

    this.s3Client = new S3Client({
      region: "auto",
      endpoint,
      credentials: {
        accessKeyId: this.requiredEnv("R2_ACCESS_KEY_ID"),
        secretAccessKey: this.requiredEnv("R2_SECRET_ACCESS_KEY"),
      },
    });

    return this.s3Client;
  }

  private toPublicUrl(key: string): string {
    const normalizedKey = this.normalizeKey(key);
    if (this.driver === "r2") {
      if (!this.publicBaseUrl) {
        throw new BadRequestException("R2 공개 URL 설정이 필요합니다.");
      }
      return `${this.publicBaseUrl}/${normalizedKey}`;
    }
    return `/uploads/${normalizedKey}`;
  }

  private normalizeKey(value: string): string {
    let key = value.trim();

    if (!key) {
      throw new BadRequestException("잘못된 파일명입니다.");
    }

    try {
      const url = new URL(key);
      const publicBase = this.publicBaseUrl
        ? new URL(this.publicBaseUrl)
        : null;
      if (publicBase && url.origin === publicBase.origin) {
        const basePath = publicBase.pathname.replace(/\/+$/, "");
        key =
          basePath && url.pathname.startsWith(`${basePath}/`)
            ? url.pathname.slice(basePath.length)
            : url.pathname;
      } else {
        key = url.pathname;
      }
    } catch {
      // URL이 아니면 그대로 경로로 처리
    }

    key = key.replace(/^\/+/, "");
    if (key.startsWith("uploads/")) key = key.slice("uploads/".length);

    const normalized = posix.normalize(key);
    if (
      normalized === "." ||
      normalized.startsWith("../") ||
      normalized.includes("/../") ||
      normalized.includes("\0") ||
      !/^[a-zA-Z0-9/_\-.]+$/.test(normalized)
    ) {
      throw new BadRequestException("잘못된 파일명입니다.");
    }

    return normalized;
  }

  private normalizeBaseUrl(value: string): string {
    return value.trim().replace(/\/+$/, "");
  }

  private resolveDriver(): UploadDriver {
    return process.env.UPLOAD_DRIVER === "r2" ? "r2" : "local";
  }

  private requiredEnv(name: string): string {
    const value = process.env[name]?.trim();
    if (!value) {
      throw new BadRequestException(`${name} 설정이 필요합니다.`);
    }
    return value;
  }
}
