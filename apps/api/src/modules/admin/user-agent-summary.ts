/**
 * 로그인 기록의 브라우저 문자열을 「브라우저 · 기기」 한 줄로 줄인다(관리자 유저 상세).
 * 원문은 기기를 꽤 자세히 드러내서 그대로 보여 주지 않는다.
 * 순서가 중요하다 — Edge·Whale·Samsung 문자열에도 「Chrome」이 들어 있고, Chrome 에도 「Safari」가 들어 있다.
 */
export function summarizeUserAgent(ua: string | null | undefined) {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Whale\//.test(ua)
      ? "Whale"
      : /SamsungBrowser\//.test(ua)
        ? "삼성 인터넷"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Chrome\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : null;
  const device = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  if (!browser && !device) return "기타";
  return [browser, device].filter(Boolean).join(" · ");
}
