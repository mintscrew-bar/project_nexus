"use client";

import { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { ExternalLink, Loader2 } from "lucide-react";
import BroadcastControlPanel from "@/components/streaming/BroadcastControlPanel";
import BroadcastSettingsEditor from "@/components/streaming/BroadcastSettingsEditor";
import { BroadcastTokenSection } from "@/app/settings/_components/BroadcastTokenSection";
import { StreamerSettingsSection } from "@/app/settings/_components/StreamerSettingsSection";
import { openBroadcastControlWindow } from "@/lib/open-broadcast-control";
import { useAuthStore } from "@/stores/auth-store";
import Link from "next/link";
import { userApi } from "@/lib/api-client";
import { StreamersClient } from "@/app/streamers/_StreamersClient";

// 「방송」 = 스트리머 목록(보는 쪽) + 방송 도구(하는 쪽). 예전 웹 메뉴 「스트리머」·설정 「방송」 탭을
// 여기로 합쳤다(2026-12-10). 이름은 앱 왼쪽 메뉴처럼 두 글자 「방송」.
const TABS = [
  { key: "streamers", label: "스트리머" },
  { key: "control", label: "조작" },
  { key: "appearance", label: "꾸미기" },
  { key: "connection", label: "연결" },
] as const;

function StreamingWorkspace() {
  const params = useSearchParams();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuthStore();
  // 처음 열 탭 — 방송 채널을 등록한 스트리머는 「조작」, 나머지는 「스트리머」 목록
  const urlTab = TABS.find((item) => item.key === params.get("tab"))?.key;
  const { data: myProfiles, isLoading: profilesLoading } = useQuery({
    queryKey: ["streaming", "my-profiles"],
    queryFn: () => userApi.getStreamerProfiles() as Promise<unknown[]>,
    enabled: !urlTab && isAuthenticated,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const deciding =
    !urlTab && (isLoading || (isAuthenticated && profilesLoading));
  const tab =
    urlTab ?? (isAuthenticated && myProfiles?.length ? "control" : "streamers");
  const preview =
    process.env.NODE_ENV !== "production" && params.get("preview") === "1";
  const selectTab = (key: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("tab", key);
    router.push(`/streaming?${next}`, { scroll: false });
  };

  return (
    <div className="mx-auto w-full max-w-[1680px] px-4 py-6 md:px-8">
      <header className="mb-5 flex flex-wrap items-center gap-4 border-b border-bg-tertiary pb-4">
        <h1 className="mr-4 text-2xl font-bold text-text-primary">방송</h1>
        <div role="tablist" aria-label="방송 작업" className="flex gap-1">
          {TABS.map((item) => (
            <button
              key={item.key}
              id={`broadcast-tab-${item.key}`}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              aria-controls="broadcast-workspace"
              onClick={() => selectTab(item.key)}
              className={`rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors ${tab === item.key ? "bg-accent-primary/15 text-accent-primary" : "text-text-tertiary hover:bg-bg-secondary hover:text-text-primary"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {tab !== "streamers" && (
          <button
            type="button"
            onClick={() =>
              openBroadcastControlWindow(
                preview ? "/broadcast-control?preview=1" : "/broadcast-control",
              )
            }
            className="ml-auto inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-text-tertiary hover:bg-bg-secondary hover:text-text-primary"
          >
            별도 창으로 열기
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        )}
      </header>
      <div
        id="broadcast-workspace"
        role="tabpanel"
        aria-labelledby={`broadcast-tab-${tab}`}
      >
        {deciding ? <Loading /> : tab === "streamers" && <StreamersClient />}
        <div hidden={deciding || tab !== "control"}>
          <BroadcastControlPanel embedded />
        </div>
        <div hidden={deciding || tab !== "appearance"}>
          <BroadcastSettingsEditor embedded />
        </div>
        {tab === "connection" &&
          (isLoading ? (
            <Loading />
          ) : !isAuthenticated ? (
            <div className="py-20 text-center text-sm text-text-secondary">
              <p>로그인하면 방송 채널과 OBS 연결을 설정할 수 있습니다.</p>
              <Link
                href="/auth/login"
                className="mt-4 inline-block text-accent-primary"
              >
                로그인
              </Link>
            </div>
          ) : (
            <div className="mx-auto max-w-5xl space-y-4">
              <div className="mb-5">
                <h2 className="text-lg font-semibold text-text-primary">
                  채널·OBS 연결
                </h2>
                <p className="mt-2 text-sm text-text-secondary">
                  방송 채널을 등록하고 방송 주소를 OBS 브라우저 소스에
                  연결하세요.
                </p>
              </div>
              <StreamerSettingsSection />
              <BroadcastTokenSection />
            </div>
          ))}
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="flex justify-center py-20">
      <Loader2 className="h-6 w-6 animate-spin text-accent-primary" />
    </div>
  );
}

export default function StreamingPage() {
  return (
    <Suspense fallback={<Loading />}>
      <StreamingWorkspace />
    </Suspense>
  );
}
