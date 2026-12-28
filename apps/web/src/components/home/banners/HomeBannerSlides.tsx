"use client";

/**
 * 홈 캐러셀 배너 네 장 — 장마다 바탕색이 통째로 다른 원색 구성(운영자 결정 2026-12-28).
 *
 * 예전 네 장은 장마다 따로 놀았고, 가짜 화면과 가짜 숫자(승률 72% 같은 예시)를 보여 줬다.
 * 지금은 진짜 값만 쓴다: 숫자는 공개 집계 API, 방송 화면은 실제 오버레이 캡처, 소식은 최신 공지,
 * 스트리머 얼굴은 인증 스트리머 목록.
 *
 * 크기는 화면 폭이 아니라 배너 틀의 폭을 따른다(컨테이너 쿼리 — 틀은 BannerCarousel 이 잡는다).
 * 넓은 틀(640px 이상, PC 홈의 2/3 칸)은 좌우 배치, 좁은 틀(폰의 3:2 칸)은 글자를 줄이고 덜어 낸다.
 * 글자 크기는 clamp(최소, 틀 폭 비율, 최대)로 잡아 그 사이에서 매끄럽게 줄어든다.
 */

import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Radio, Users } from "lucide-react";
import { apiClient, communityApi } from "@/lib/api-client";
import { NEXUS_DISCORD_INVITE_URL } from "@/lib/constants";
import { cn } from "@/lib/utils";

/** 장마다 조작 버튼(점 · 화살표) 색을 맞추려고 캐러셀에 알려 주는 바탕 밝기 */
export const HOME_BANNER_TONES = ["dark", "light", "light", "light"] as const;
export const HOME_BANNER_COUNT = HOME_BANNER_TONES.length;

/** GET /api/public/home-banner 응답 */
type HomeBannerData = {
  users: number;
  matches: number;
  clans: number;
  recruitingClans: number;
  streamerCount: number;
  streamers: { userId: string; name: string; avatar: string | null }[];
};

/** 공지 글 한 줄 — 최근 업데이트 장이 쓰는 칸만 */
type NoticePost = { id: string; title: string; createdAt: string };

/** 배너 숫자와 스트리머 줄 — 5분에 한 번이면 충분한 홍보용 값이다 */
function useHomeBanner() {
  return useQuery<HomeBannerData>({
    queryKey: ["home", "banner"],
    queryFn: async () => (await apiClient.get("/public/home-banner")).data,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

/** 최신 공지 — 홈 아래쪽 공지 카드와 같은 키라 한 번만 불러온다 */
function useLatestNotices() {
  return useQuery<NoticePost[]>({
    queryKey: ["dashboard", "noticePosts"],
    queryFn: async () => {
      const data = await communityApi.getPosts({
        category: "NOTICE",
        limit: 5,
      });
      const posts = Array.isArray(data) ? data : (data?.posts ?? []);
      return posts.slice(0, 5);
    },
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

// ── 공통 조각 ────────────────────────────────────────────────────────────────

/** 장 하나의 바깥 틀 — 캐러셀 칸을 꽉 채운다 */
function Slide({
  children,
  className,
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={cn(
        "relative h-full w-full overflow-hidden rounded-panel",
        className,
      )}
      style={style}
    >
      {children}
    </div>
  );
}

/** 왼쪽 위 작은 영문 꼬리표 */
function Eyebrow({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "whitespace-nowrap text-[clamp(10px,1.4cqw,13px)] font-extrabold tracking-[0.2em]",
        className,
      )}
    >
      {children}
    </p>
  );
}

/** 알약 모양 버튼 — 좁은 틀에서는 글자와 여백을 줄인다 */
function Pill({
  href,
  children,
  className,
  external,
  arrow,
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
  /** 새 창으로 여는 바깥 주소(디스코드) */
  external?: boolean;
  arrow?: boolean;
}) {
  const body = (
    <>
      {children}
      {arrow && <ArrowRight className="h-[1.1em] w-[1.1em]" strokeWidth={3} />}
    </>
  );
  const classes = cn(
    "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] font-extrabold transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
    "[@container(min-width:640px)]:px-5 [@container(min-width:640px)]:py-2.5 [@container(min-width:640px)]:text-[14px]",
    className,
  );
  return external ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={classes}
    >
      {body}
    </a>
  ) : (
    <Link href={href} className={classes}>
      {body}
    </Link>
  );
}

/** 장 안쪽 여백 — 좁은 틀에서는 줄이고, 아래는 캐러셀 점이 놓일 자리를 남긴다.
 *  넓은 틀의 좌우 56px 는 화살표 버튼(양끝 12~40px)과 글자가 붙지 않게 잡은 값이다 */
const PAD =
  "px-4 pb-8 pt-4 [@container(min-width:640px)]:px-14 [@container(min-width:640px)]:pb-10 [@container(min-width:640px)]:pt-9";
/** 큰 제목 글자 */
const TITLE =
  "break-keep text-[clamp(21px,4.6cqw,44px)] font-black leading-[1.1]";

// ── 1. 진짜 숫자 ─────────────────────────────────────────────────────────────

function StatsSlide({ gamePrefix }: { gamePrefix: string }) {
  const { data } = useHomeBanner();
  const number = (value: number) => value.toLocaleString("ko-KR");
  const stats = data
    ? [
        { value: number(data.users), unit: "명", label: "함께하는 소환사" },
        { value: number(data.matches), unit: "판", label: "치른 내전" },
        { value: number(data.clans), unit: "곳", label: "활동 중인 클랜" },
      ]
    : [];
  return (
    <Slide
      style={{
        background: "linear-gradient(120deg,#6d28d9,#4f46e5 60%,#2563eb)",
      }}
    >
      {/* 뒤에 크게 비치는 숫자 — 치른 내전 수 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-[2cqw] -top-[6cqw] select-none text-[31cqw] font-black leading-none text-white/[0.09]"
      >
        {data?.matches ?? ""}
      </div>
      <div className={cn("relative flex h-full flex-col justify-between", PAD)}>
        <Eyebrow className="text-white/70">NEXUS · 지금까지</Eyebrow>
        <div className="flex flex-wrap items-end gap-x-[4.6cqw] gap-y-3">
          {data ? (
            stats.map((stat) => (
              <div key={stat.label}>
                <p className="whitespace-nowrap text-[clamp(30px,7.9cqw,76px)] font-black leading-[0.9] tabular-nums text-white">
                  {stat.value}
                  <span className="ml-0.5 text-[0.32em] font-extrabold text-white/60">
                    {stat.unit}
                  </span>
                </p>
                <p className="mt-1.5 whitespace-nowrap text-[clamp(11px,1.6cqw,15px)] font-bold text-white/75">
                  {stat.label}
                </p>
              </div>
            ))
          ) : (
            // 숫자를 아직 못 받았거나 집계가 실패했을 때 — 빈 칸 대신 한 줄 소개
            <h2 className={cn(TITLE, "w-full text-white")}>
              경매로 팀을 짜고,
              <br />
              기록은 자동으로
            </h2>
          )}
          <div className="[@container(min-width:640px)]:ml-auto [@container(min-width:640px)]:pb-1">
            <Pill
              href={`${gamePrefix}/tournaments?create=true`}
              arrow
              className="bg-white text-[#0b0b10] focus-visible:ring-white focus-visible:ring-offset-indigo-600"
            >
              내전 방 만들기
            </Pill>
          </div>
        </div>
      </div>
    </Slide>
  );
}

// ── 2. 스트리머 지원 ─────────────────────────────────────────────────────────

/** 실제 방송 오버레이 캡처(밴픽 장면) — 스트리머 설명서가 쓰는 그림 */
const OVERLAY_SHOT = "/images/guide/streaming-scene-banpick.webp";

function StreamerSlide({ gamePrefix }: { gamePrefix: string }) {
  return (
    <Slide className="bg-sky-500">
      {/* 방송 화면을 오른쪽에 꽉 채우고, 왼쪽 끝은 하늘색 바탕으로 풀어 글자 자리를 낸다 */}
      <div
        aria-hidden
        className="absolute inset-y-0 right-0 w-[54%] [@container(min-width:640px)]:w-[60%]"
        style={{
          maskImage: "linear-gradient(90deg, transparent, #000 30%)",
          WebkitMaskImage: "linear-gradient(90deg, transparent, #000 30%)",
        }}
      >
        <Image
          src={OVERLAY_SHOT}
          alt=""
          fill
          sizes="(max-width: 1024px) 60vw, 520px"
          className="object-cover object-right"
        />
      </div>
      <div
        className={cn(
          "relative flex h-full w-[62%] flex-col justify-between [@container(min-width:640px)]:w-[50%]",
          PAD,
        )}
      >
        <Eyebrow className="text-black/60">FOR STREAMERS</Eyebrow>
        <div>
          <h2 className={cn(TITLE, "text-black")}>
            내전 방송,
            <br />
            화면은 저희가
          </h2>
          <p className="mt-2 hidden break-keep text-[15px] font-semibold text-black/65 [@container(min-width:640px)]:block">
            OBS에 링크 한 줄이면 장면이 알아서 넘어갑니다
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5 [@container(min-width:640px)]:mt-4 [@container(min-width:640px)]:gap-2">
            <Pill
              href={`${gamePrefix}/guide/streaming`}
              arrow
              className="bg-[#0b0b10] text-white focus-visible:ring-black focus-visible:ring-offset-sky-500"
            >
              방송 가이드
            </Pill>
            <Pill
              href="/download"
              // 좁은 틀에서는 방송 화면과 겹쳐 뺀다(설명서 안에서 앱으로 이어진다)
              className="hidden bg-black/15 text-black focus-visible:ring-black focus-visible:ring-offset-sky-500 [@container(min-width:640px)]:inline-flex"
            >
              앱 받기
            </Pill>
          </div>
        </div>
      </div>
    </Slide>
  );
}

// ── 3. 최근 업데이트 ─────────────────────────────────────────────────────────

/**
 * 공지 제목을 배너용 큰 제목과 한 줄 설명으로 나눈다.
 * 공지는 「[업데이트] 큰 제목 — 설명」 꼴로 쓰는 일이 많다. 그 꼴이 아니면 제목 전체를 큰 제목으로 쓴다.
 */
export function splitNoticeTitle(title: string): {
  headline: string;
  detail: string | null;
} {
  const plain = title.replace(/^\s*\[[^\]]*\]\s*/, "").trim();
  const [headline, ...rest] = plain.split(/\s+[—–-]\s+/);
  const detail = rest.join(" — ").trim();
  return { headline: headline.trim() || plain, detail: detail || null };
}

/** 공지 날짜를 「12.28」 꼴로(한국 시간 기준) */
function noticeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${month}.${day.padStart(2, "0")}`;
}

function UpdateSlide() {
  const { data: notices = [] } = useLatestNotices();
  const latest = notices[0];
  const { headline, detail } = latest
    ? splitNoticeTitle(latest.title)
    : // 공지를 아직 못 불러왔거나 하나도 없을 때
      {
        headline: "새 소식은 공지에서",
        detail: "업데이트와 점검 안내를 모아 둡니다",
      };
  const noticesHref = "/community?category=NOTICE";
  return (
    <Slide className="bg-amber-400">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-[1cqw] -top-[5cqw] select-none text-[27cqw] font-black leading-none text-black/[0.07]"
      >
        NEW
      </div>
      <div className={cn("relative flex h-full flex-col justify-between", PAD)}>
        <Eyebrow className="text-black/60">
          UPDATE{latest ? ` · ${noticeDate(latest.createdAt)}` : ""}
        </Eyebrow>
        <div>
          <h2 className={cn(TITLE, "line-clamp-2 text-black")}>{headline}</h2>
          {detail && (
            <p className="mt-1.5 line-clamp-1 break-keep text-[clamp(12px,1.7cqw,16px)] font-semibold text-black/65 [@container(min-width:640px)]:mt-2">
              {detail}
            </p>
          )}
          <div className="mt-2.5 flex items-center gap-3 [@container(min-width:640px)]:mt-4">
            <Pill
              href={latest ? `/community/${latest.id}` : noticesHref}
              arrow
              className="bg-[#0b0b10] text-white focus-visible:ring-black focus-visible:ring-offset-amber-400"
            >
              자세히 보기
            </Pill>
            {notices.length > 1 && (
              <Link
                href={noticesHref}
                className="whitespace-nowrap text-[12px] font-bold text-black/60 underline-offset-2 hover:underline [@container(min-width:640px)]:text-[13px]"
              >
                지난 소식 더 보기
              </Link>
            )}
          </div>
        </div>
      </div>
    </Slide>
  );
}

// ── 4. 스트리머 · 클랜 모집 ──────────────────────────────────────────────────

/** 프로필 사진이 없거나 못 불러왔을 때 */
const AVATAR_FALLBACK = "/images/placeholders/non-avatar-256.png";

/** 스트리머 얼굴 하나 — 누르면 그 스트리머 페이지로 */
function StreamerFace({
  streamer,
  showName,
}: {
  streamer: HomeBannerData["streamers"][number];
  /** 넓은 틀에서만 사진 아래에 이름을 적는다 */
  showName: boolean;
}) {
  return (
    <Link
      href={`/streamers/${streamer.userId}`}
      title={streamer.name}
      className="group block min-w-0 text-center focus-visible:outline-none"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- 디스코드 · 방송 플랫폼의 바깥 주소라 next/image 를 거치지 않는다 */}
      <img
        src={streamer.avatar || AVATAR_FALLBACK}
        alt=""
        loading="lazy"
        onError={(event) => {
          // 바깥 사진이 깨지면 기본 그림으로(한 번만)
          const img = event.currentTarget;
          if (!img.src.endsWith(AVATAR_FALLBACK)) img.src = AVATAR_FALLBACK;
        }}
        className={cn(
          "mx-auto aspect-square rounded-full object-cover shadow-[0_0_0_2px_#fff8ef,0_0_0_4px_#7c3aed] transition-transform group-hover:scale-105 group-focus-visible:scale-105",
          showName ? "w-[clamp(52px,7.3cqw,70px)]" : "w-9",
        )}
      />
      {showName && (
        <span className="mt-2.5 block truncate text-[12px] font-extrabold text-zinc-950/85">
          {streamer.name}
        </span>
      )}
    </Link>
  );
}

function JoinSlide() {
  const { data } = useHomeBanner();
  const streamers = data?.streamers ?? [];
  const buttons = (
    <div className="flex flex-wrap gap-1.5 [@container(min-width:640px)]:gap-2">
      <Pill
        href="/partners"
        arrow
        className="bg-[#0b0b10] text-white focus-visible:ring-black focus-visible:ring-offset-[#fff8ef]"
      >
        함께하는 방법
      </Pill>
      <Pill
        href={NEXUS_DISCORD_INVITE_URL}
        external
        className="bg-[#5865F2] text-white focus-visible:ring-[#5865F2] focus-visible:ring-offset-[#fff8ef]"
      >
        Discord 참가
      </Pill>
    </div>
  );
  return (
    <Slide className="bg-[#fff8ef]">
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(54%_100%_at_78%_46%,rgba(196,181,253,.34),transparent_70%)]"
      />
      <div
        className={cn(
          "relative flex h-full flex-col justify-between [@container(min-width:640px)]:flex-row [@container(min-width:640px)]:justify-start",
          PAD,
        )}
      >
        {/* 왼쪽(좁은 틀에서는 위): 꼬리표 · 제목 · 버튼 */}
        <div className="flex flex-col [@container(min-width:640px)]:w-[42%] [@container(min-width:640px)]:flex-shrink-0 [@container(min-width:640px)]:justify-between">
          <Eyebrow className="text-violet-700/80">JOIN US</Eyebrow>
          <div className="mt-2 [@container(min-width:640px)]:mt-0">
            <h2 className={cn(TITLE, "text-zinc-950")}>
              스트리머·클랜을
              <br />
              <span className="text-violet-600">찾고 있어요</span>
            </h2>
            {/* 넓은 틀에서는 제목 바로 아래에 버튼 */}
            <div className="mt-4 hidden [@container(min-width:640px)]:block">
              {buttons}
            </div>
          </div>
        </div>

        {/* 오른쪽(넓은 틀): 얼굴 줄과 숫자 칸 */}
        <div className="hidden min-w-0 flex-1 flex-col justify-center pl-6 [@container(min-width:640px)]:flex">
          {streamers.length > 0 && (
            <>
              <p className="text-[13px] font-extrabold text-zinc-950/55">
                이미 함께하는 스트리머
              </p>
              <div
                className="mt-3 grid gap-2"
                style={{
                  gridTemplateColumns: `repeat(${streamers.length}, minmax(0, 1fr))`,
                }}
              >
                {streamers.map((streamer) => (
                  <StreamerFace
                    key={streamer.userId}
                    streamer={streamer}
                    showName
                  />
                ))}
              </div>
            </>
          )}
          <div className="mt-5 flex gap-2.5">
            <Link
              href="/streamers"
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-white px-4 py-3 shadow-[0_6px_18px_rgba(80,50,140,.12)] transition-transform hover:scale-[1.02]"
            >
              <Radio className="h-5 w-5 flex-shrink-0 text-violet-600" />
              <span className="whitespace-nowrap text-[14px] font-extrabold text-zinc-950">
                인증 스트리머{" "}
                {data && (
                  <span className="text-violet-600">
                    {data.streamerCount}명
                  </span>
                )}
              </span>
            </Link>
            <Link
              href="/clans"
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-white px-4 py-3 shadow-[0_6px_18px_rgba(80,50,140,.12)] transition-transform hover:scale-[1.02]"
            >
              <Users className="h-5 w-5 flex-shrink-0 text-violet-600" />
              <span className="truncate whitespace-nowrap text-[14px] font-extrabold text-zinc-950">
                클랜{" "}
                {data && (
                  <span className="text-violet-600">{data.clans}곳</span>
                )}
                {/* 칸이 좁으면(태블릿) 글자가 잘려서 모집 중인 수는 넓은 틀에서만 */}
                {data && data.recruitingClans > 0 && (
                  <span className="hidden text-zinc-950/50 [@container(min-width:880px)]:inline">
                    {" "}
                    · {data.recruitingClans}곳 모집 중
                  </span>
                )}
              </span>
            </Link>
          </div>
        </div>

        {/* 좁은 틀: 얼굴을 작게 겹쳐 한 줄 + 숫자 한 줄, 그 아래 버튼 */}
        <div className="[@container(min-width:640px)]:hidden">
          {streamers.length > 0 && (
            <div className="mb-2.5 flex items-center gap-2.5">
              <div className="flex -space-x-2">
                {streamers.map((streamer) => (
                  <StreamerFace
                    key={streamer.userId}
                    streamer={streamer}
                    showName={false}
                  />
                ))}
              </div>
              {data && (
                <p className="whitespace-nowrap text-[12px] font-extrabold text-zinc-950/70">
                  스트리머 {data.streamerCount}명 · 클랜 {data.clans}곳
                </p>
              )}
            </div>
          )}
          {buttons}
        </div>
      </div>
    </Slide>
  );
}

/** 캐러셀에 넣을 네 장 — 순서는 HOME_BANNER_TONES 와 맞춘다 */
export function homeBannerSlides(gamePrefix: string) {
  return [
    <StatsSlide key="stats" gamePrefix={gamePrefix} />,
    <StreamerSlide key="streamer" gamePrefix={gamePrefix} />,
    <UpdateSlide key="update" />,
    <JoinSlide key="join" />,
  ];
}
