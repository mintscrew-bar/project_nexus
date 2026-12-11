import { Injectable } from "@nestjs/common";

/** 측정값 하나에 남길 칸 수·칸 이름 규칙·글자 길이 */
const MAX_KEYS = 30;
const KEY_RE = /^[A-Za-z0-9_]{1,24}$/;
const MAX_TEXT = 80;

/**
 * 측정값 하나를 로그에 남길 모양으로 — 숫자(유한)·참거짓·null·짧은 글자만, 칸 이름은 영문·숫자·_ 만.
 * 글자의 줄바꿈은 공백으로 바꾼다(로그 한 줄에 가짜 줄을 끼워 넣지 못하게).
 */
export function sanitizeDiagSample(
  raw: Record<string, unknown>,
): Record<string, number | boolean | string | null> {
  const out: Record<string, number | boolean | string | null> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_KEYS) break;
    if (!KEY_RE.test(key)) continue;
    if (value === null || typeof value === "boolean") out[key] = value;
    else if (typeof value === "number" && Number.isFinite(value))
      out[key] = value;
    else if (typeof value === "string")
      out[key] = value.replace(/[\r\n]+/g, " ").slice(0, MAX_TEXT);
  }
  return out;
}

/**
 * 앱 진단 기록(2026-12-11) — 「앱을 켜고 랭크 게임을 하면 게임이 느려진 느낌」 원인 찾기용.
 * 웹 화면(애니메이션·그리기 시간)과 앱 본체(CPU·GPU·롤 연결)가 보낸 측정값을 서버 로그에 한 줄씩 남긴다.
 * DB 에는 쓰지 않는다 — `docker logs nexus-api | grep desktop-diag` 로 본다. 원인을 찾으면 뺀다.
 * 운영 Nest 로거는 error·warn 만 찍으므로(main.ts) 표준 출력에 직접 쓴다.
 */
@Injectable()
export class DesktopDiagService {
  private readonly write = (line: string) => console.log(line);

  record(
    source: "web" | "app",
    userId: string,
    samples: Record<string, unknown>[],
  ) {
    const who = userId.slice(0, 8);
    for (const sample of samples) {
      this.write(
        `[desktop-diag] ${source} u=${who} ${JSON.stringify(sanitizeDiagSample(sample))}`,
      );
    }
    return { ok: true };
  }
}
