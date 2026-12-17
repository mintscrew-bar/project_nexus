import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { pickSiteOgImage, SITE_OG_IMAGES } from "@/lib/og-site-images";

/**
 * 링크 미리보기 공용 그림 — 받아 갈 때마다 세 장 중 하나를 준다.
 *
 * 모든 화면의 og:image 가 이 주소 하나를 가리킨다(lib/seo.ts). 화면마다 그림 주소를 바꿔 적지 않는 이유:
 * 메타데이터가 빌드 때 굳는 화면이 많아서, 그쪽에서 고르면 배포할 때 한 번 정해지고 끝난다.
 *
 * 주의 — 디스코드·카카오톡은 한 번 가져간 미리보기를 한동안 저장해 둔다. 그래서 같은 링크가
 * 볼 때마다 바뀌지는 않고, 링크가 새로 올라와 미리보기를 새로 만들 때마다 셋 중 하나가 뽑힌다.
 * 우리 쪽(클라우드플레어 포함)에서는 저장하지 않게 no-store 로 내보낸다.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const picked = pickSiteOgImage();
  try {
    // 운영(standalone)·개발 모두 실행 위치가 apps/web 이고 그 아래 public 이 있다
    const file = await readFile(path.join(process.cwd(), "public", picked));
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch {
    // 파일을 못 읽으면 정적 주소로 넘긴다 — 미리보기 그림이 아예 빠지는 것보다 낫다
    return NextResponse.redirect(new URL(SITE_OG_IMAGES[0], request.url), 307);
  }
}
