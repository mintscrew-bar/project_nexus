/**
 * Riot ID(이름#태그) 입력 정리.
 *
 * 롤 클라이언트·디스코드에서 Riot ID 를 복사하면 글자 방향을 표시하는 보이지 않는
 * 유니코드 문자(U+2066~U+2069 등)가 앞뒤에 붙어 온다. 화면에서는 똑같아 보여도
 * 라이엇은 다른 이름으로 보고 "찾을 수 없음"을 돌려준다.
 * 여기서 그런 문자·앞뒤 공백·태그 앞 # 를 걷고, 이름 칸이나 태그 칸에 "이름#태그"를
 * 통째로 넣은 경우는 # 기준으로 나눈다(라이엇 이름·태그에는 # 를 쓸 수 없다).
 */

// 폭 없는 공백·방향 표시·BOM 등 눈에 안 보이는 문자
const INVISIBLE_CHARS = /[\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g;

export function stripInvisibleChars(value: string): string {
  return value.replace(INVISIBLE_CHARS, "");
}

export function normalizeRiotId(
  rawGameName: string,
  rawTagLine: string,
): { gameName: string; tagLine: string } {
  let gameName = stripInvisibleChars(rawGameName ?? "").trim();
  let tagLine = stripInvisibleChars(rawTagLine ?? "").trim();

  // 이름 칸에 "이름#태그"가 통째로 들어온 경우 — 태그 칸이 비었거나 같은 태그면 나눈다
  const hashAt = gameName.indexOf("#");
  if (hashAt > 0) {
    const pastedTag = gameName.slice(hashAt + 1).trim();
    gameName = gameName.slice(0, hashAt).trim();
    if (!tagLine.replace(/^#/, "")) tagLine = pastedTag;
  }

  // 태그 칸에 "이름#태그"(또는 "#태그")가 들어온 경우 — 마지막 # 뒤만 태그로 쓴다.
  // 이름 칸이 비어 있으면 # 앞을 이름으로 채운다.
  const tagHashAt = tagLine.lastIndexOf("#");
  if (tagHashAt >= 0) {
    const beforeHash = tagLine.slice(0, tagHashAt).trim();
    tagLine = tagLine.slice(tagHashAt + 1).trim();
    if (!gameName && beforeHash)
      gameName = beforeHash.replace(/#.*$/, "").trim();
  }

  return { gameName, tagLine };
}
