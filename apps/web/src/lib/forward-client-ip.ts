import type { NextRequest } from "next/server";

/**
 * Next 라우트 핸들러가 API 를 대신 부를 때 실어 보낼 "원래 클라이언트 IP" 헤더.
 *
 * `/api/auth/(me|refresh|login|register|logout|callback)` 은 nginx 가 web 으로 보내고,
 * web 이 다시 API(`http://api:4000`)를 부른다. 이때 헤더를 싣지 않으면 API 가 보는
 * 상대는 언제나 web 컨테이너 하나라, IP 기준 요청 제한과 로그인 실패 잠금이 전 사용자를
 * 한 묶음으로 센다 — 한 사람이 한도를 채우면 모두의 세션 갱신·로그인이 429 가 된다
 * (2026-12 전수 점검 H5).
 *
 * 신뢰 근거:
 *  - nginx 는 `X-Real-IP`·`X-Forwarded-For` 를 클라이언트가 보낸 값이 아니라
 *    `$client_ip`(Cloudflare 의 CF-Connecting-IP)로 덮어쓴다(nginx/nginx.conf).
 *  - web 컨테이너는 호스트 포트를 열지 않아 nginx 를 거치지 않고는 닿을 수 없다.
 *  - API 는 사설 대역만 프록시로 신뢰하므로(main.ts 의 trust proxy), web 컨테이너가
 *    보낸 X-Forwarded-For 의 값이 req.ip 가 된다.
 *
 * IP 를 알 수 없으면 빈 객체를 돌려준다 — 헤더를 지어내지 않는다.
 */
export function clientIpHeaders(request: NextRequest): Record<string, string> {
  const ip = resolveClientIp(request);
  return ip ? { "X-Forwarded-For": ip } : {};
}

/** 형식이 IP 주소처럼 보이는 값만 통과시킨다(헤더 주입·쓰레기 값 방지). */
const IP_PATTERN = /^[0-9a-fA-F:.]{3,45}$/;

function resolveClientIp(request: NextRequest): string | null {
  // nginx 가 넣어 주는 단일 값. 가장 믿을 수 있다.
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && IP_PATTERN.test(realIp)) return realIp;

  // 없으면 X-Forwarded-For 의 맨 오른쪽(우리 쪽 프록시가 붙인 값)을 쓴다.
  // 맨 왼쪽은 클라이언트가 지어낼 수 있다.
  const forwarded = request.headers.get("x-forwarded-for");
  const last = forwarded?.split(",").pop()?.trim();
  if (last && IP_PATTERN.test(last)) return last;

  return null;
}
