/**
 * 검색엔진용 구조화 데이터(JSON-LD)를 `<script type="application/ld+json">` 안에 넣을 문자열로 만든다.
 *
 * `JSON.stringify` 는 `<` 를 그대로 둔다. 그래서 값에 `</script>` 가 들어 있으면 브라우저가
 * 거기서 스크립트를 닫고 뒤에 이어지는 `<script>…` 를 새 스크립트로 실행한다.
 * 클랜 이름·설명, 게시글 제목, 작성자 이름처럼 사용자가 쓴 글이 이 안에 들어간다
 * (2026-12 보안 점검: 클랜 설명으로 실제 Chromium 에서 실행되는 것을 확인했다).
 *
 * HTML 이 특별하게 보는 글자를 JSON 유니코드 이스케이프로 바꾼다. JSON 으로 읽으면 원래
 * 글자 그대로라 검색엔진이 받는 데이터는 같다.
 * - `<` `>` `&`: 태그·문자 참조로 해석되지 않게
 * - U+2028·U+2029: 옛 JS 엔진에서 줄바꿈으로 취급되던 글자
 *
 * `dangerouslySetInnerHTML={{ __html: JSON.stringify(...) }}` 는 쓰지 말고 이 함수를 쓴다
 * (eslint 규칙으로 막아 둠).
 */
export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
