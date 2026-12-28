import Link from "next/link";
import { fetchPublicJson } from "@/lib/public-api-server";
import ClansPageClient from "./_ClansPageClient";

/** 대기 화면에 깔아 둘 클랜 수의 상한. */
const PREVIEW_CLANS = 30;
/** 클랜 목록을 다시 받는 간격(초). 검색 로봇용이라 실시간일 필요가 없다. */
const REVALIDATE_SECONDS = 600;

type PreviewClan = {
  id: string;
  name: string;
  tag?: string | null;
  description?: string | null;
  isRecruiting?: boolean;
};

/**
 * 클랜 둘러보기 — 서버 쪽 껍데기.
 *
 * 실제 화면은 `_ClansPageClient` 가 브라우저에서 그린다. 그 화면은 주소의 검색
 * 값을 읽어서 서버 HTML 에는 대기 화면만 실리는데, 예전 대기 화면은 회색 뼈대라
 * 검색 로봇에게는 빈 페이지였다. 여기서 클랜 목록을 한 번 받아 이름·소개를
 * 대기 화면으로 넘긴다 — 로봇은 클랜 이름과 클랜 주소를 읽고, 사람은 본 화면이
 * 뜨기 전 잠깐 같은 목록을 본다.
 */
export default async function ClansPage() {
  const data = await fetchPublicJson<PreviewClan[]>(
    "/clans",
    REVALIDATE_SECONDS,
  );
  const clans = (Array.isArray(data) ? data : []).slice(0, PREVIEW_CLANS);

  return (
    <ClansPageClient
      fallback={
        <div className="flex-grow p-4 md:p-6">
          <div className="container mx-auto max-w-5xl">
            <h1 className="text-lg font-extrabold text-text-primary">
              클랜 둘러보기
            </h1>
            <p className="mt-1 text-sm text-text-secondary">
              롤 내전을 함께 뛸 클랜을 찾아 합류하세요.
            </p>
            {clans.length > 0 && (
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {clans.map((clan) => (
                  <li key={clan.id}>
                    <Link
                      href={`/clans/${clan.id}`}
                      className="block rounded-lg bg-bg-secondary px-3 py-2.5"
                    >
                      <span className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                        <span className="min-w-0 truncate break-keep">
                          {clan.name}
                        </span>
                        {clan.tag && (
                          <span className="flex-shrink-0 whitespace-nowrap text-xs font-normal text-text-muted">
                            {clan.tag}
                          </span>
                        )}
                        {clan.isRecruiting && (
                          <span className="ml-auto flex-shrink-0 whitespace-nowrap text-xs font-normal text-accent-success">
                            모집 중
                          </span>
                        )}
                      </span>
                      {clan.description && (
                        <span className="mt-0.5 block truncate text-xs text-text-secondary">
                          {clan.description}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      }
    />
  );
}
