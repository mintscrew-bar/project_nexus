/**
 * 서버 컴포넌트에서 공개 API 를 읽는 작은 도우미.
 *
 * 목록 화면(커뮤니티·클랜)은 브라우저에서 데이터를 받아 그려서, 서버가 내보내는
 * HTML 에는 뼈대만 실린다. 검색 로봇이 읽을 글자가 없으니 서버에서 목록을 한 번
 * 받아 대기 화면에 깔아 두는데, 그때 쓰는 읽기 전용 호출이다.
 *
 * - 로그인이 필요 없는 주소에만 쓴다(쿠키·토큰을 싣지 않는다).
 * - 실패하면 null 을 준다 — 빌드 중이거나 API 점검 중이어도 페이지는 떠야 한다.
 */
const API_BASE =
  process.env.API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:4000";

export async function fetchPublicJson<T>(
  path: string,
  revalidateSeconds: number,
): Promise<T | null> {
  try {
    const response = await fetch(`${API_BASE}/api${path}`, {
      next: { revalidate: revalidateSeconds },
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}
