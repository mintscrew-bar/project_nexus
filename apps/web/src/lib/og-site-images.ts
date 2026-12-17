/**
 * 링크 미리보기 공용 그림 (2026-12-17 사용자 결정).
 *
 * 세 장을 돌아가며 쓴다 — 어두운 바탕 + 5대5 점 / 밝은 바탕 + 5대5 점 / 어두운 바탕 + 양 끝 파랑·빨강 빛.
 * 셋 다 가운데 정렬에 작은 로고·한마디(「오늘 내전 한 판 어때요?」)·작은 설명 줄이다.
 * 카카오톡은 그림 가운데만 잘라 보여 주므로 내용을 가운데에 모았다.
 * 그림은 HTML 로 짜서 1200×630 으로 찍은 정적 파일이다(public/images/og).
 */
export const SITE_OG_IMAGES = [
  "/images/og/site-1.png",
  "/images/og/site-2.png",
  "/images/og/site-3.png",
] as const;

export const SITE_OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** 셋 중 하나를 고른다. random 은 0 이상 1 미만(시험에서 바꿔 끼운다) */
export function pickSiteOgImage(random: number = Math.random()): string {
  const index = Math.min(
    SITE_OG_IMAGES.length - 1,
    Math.max(0, Math.floor(random * SITE_OG_IMAGES.length)),
  );
  return SITE_OG_IMAGES[index];
}
