import type { Metadata } from "next";
import Link from "next/link";
import {
  Clapperboard,
  Gamepad2,
  Keyboard,
  Link2,
  MonitorPlay,
  Palette,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Type,
  Volume2,
} from "lucide-react";
import { guideGame, guideUrl } from "@/lib/guide-links";
import {
  Bullet,
  BulletList,
  GuideFigure,
  GuidePageLayout,
  GuideSection,
  GuideStep,
  InfoCard,
} from "../_components/GuidePageLayout";

/**
 * 스트리머용 방송 설명서.
 *
 * 화면 문구는 실제 화면(방송 메뉴의 연결·조작·꾸미기 탭)과 같게 적는다 —
 * 버튼 이름이 바뀌면 여기도 같이 바꾼다. 캡처는 `public/images/guide/streaming-*.webp`.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ game: string }>;
}): Promise<Metadata> {
  const game = guideGame((await params).game);
  return {
    title: "방송 가이드 (스트리머용) — Nexus",
    description:
      "방송 채널 등록, OBS 브라우저 소스 연결, 장면 조작, 화면 꾸미기, 실시간 밴픽 화면까지 내전 방송에 필요한 설정을 순서대로 안내합니다.",
    alternates: { canonical: guideUrl("/guide/streaming", game) },
  };
}

/** OBS 에 넣을 수 있는 링크 4종 — 연결 탭 「방송 오버레이 (OBS)」 칸과 같은 이름·순서 */
const OVERLAY_LINKS = [
  [
    "컨트롤 모드",
    "추천. 이 링크 하나만 넣어 두고 조작 패널이나 외부 장비로 장면을 바꿉니다.",
  ],
  [
    "방 상태 자동",
    "방의 진행 단계(대기 → 경매·드래프트 → 역할 선택)를 알아서 따라갑니다. 조작 없이 방송할 때.",
  ],
  ["대진표", "대진표만 고정으로 띄웁니다. 별도 소스로 항상 보여 줄 때."],
  ["경기 중계", "지금 진행 중인 경기(진영·팀)만 띄웁니다."],
] as const;

/** 방송 화면에 나오는 장면 — 캡처와 한 줄 설명 */
const SCENES = [
  [
    "waiting",
    "대기실",
    "참가자가 모이는 동안. 사이트 방 대기실과 같은 참가자 카드로 누가 들어왔고 누가 준비했는지 보입니다.",
  ],
  ["auction", "경매", "매물 선수, 현재 입찰가, 남은 시간, 팀별 영입 현황."],
  ["intro", "경기 소개", "두 팀 라인업을 라인별로 맞대어 보여 줍니다."],
  ["result", "경기 결과", "승패와 선수별 KDA·피해량·아이템."],
  ["bracket", "대진표", "토너먼트 진행 상황."],
  ["break", "휴식", "쉬는 시간 화면. 남은 시간을 띄울 수 있습니다."],
] as const;

/** 조작 패널의 칸 — 패널에 적힌 이름 그대로 */
const CONTROL_PARTS = [
  [
    "지금 단계에 쓸 장면 · 다른 장면",
    "누르는 즉시 방송 화면이 그 장면으로 바뀝니다. 「자동」은 방 상태를 따라가는 기본값이고, 지금 단계와 상관없는 장면은 「다른 장면」에 모여 있습니다.",
  ],
  [
    "중계 경기",
    "대진표가 생기면 경기 목록이 뜹니다. 「이 경기 중계」를 누른 경기가 경기 소개·결과 장면에 나옵니다.",
  ],
  [
    "즉석 연출",
    "결과 다시 보기, 라인업 패널, 하단 정보바, 밴픽 자동 전환을 켜고 끕니다. 띄운 선수 카드를 바로 내릴 수도 있습니다.",
  ],
  [
    "휴식 카운트다운",
    "3·5·10·15분을 누르면 휴식 화면으로 바뀌고 남은 시간이 뜹니다. 끝나면 「곧 재개합니다」로 바뀌고, 다음 장면은 직접 넘깁니다.",
  ],
  ["선수 카드", "선수 이름을 누르면 그 선수 카드가 12초 동안 화면에 뜹니다."],
  [
    "화면 문구",
    "하단바의 제목·부제와 대기·휴식 화면의 문구를 바꿉니다. 비워 두면 방 제목과 진행 단계가 나옵니다.",
  ],
  [
    "공지 문구",
    "화면 위쪽에 짧은 안내를 띄웁니다. 자주 쓰는 문구는 저장해 두고 눌러서 띄울 수 있습니다.",
  ],
] as const;

/** 밴픽 화면 선수 이름 표시 4가지 — 꾸미기 「이름 표시」 칸의 버튼 순서 */
const DRAFT_NAME_MODES = [
  ["숨김", "글자 없이 챔피언 그림만 보입니다."],
  ["사이트 닉네임", "넥서스 닉네임을 보여 줍니다. 기본값."],
  ["롤 닉네임", "롤에서 쓰는 이름을 보여 줍니다."],
  ["둘 다", "넥서스 닉네임을 크게, 롤 닉네임을 그 아래 작게 보여 줍니다."],
] as const;

/** 자주 겪는 문제 — 증상과 해결 */
const TROUBLES = [
  {
    icon: RefreshCw,
    title: "새 기능·수정 사항이 방송 화면에 안 보여요",
    body: "OBS 는 한 번 연 방송 화면을 계속 그대로 씁니다. 넥서스가 업데이트된 뒤에는 OBS 에서 브라우저 소스를 더블클릭해 속성을 열고 「현재 페이지 캐시 새로 고침」을 누르세요. 방송을 켜기 전에 한 번 눌러 두면 안전합니다.",
  },
  {
    icon: MonitorPlay,
    title: "화면에 아무것도 안 나와요",
    body: "방송 화면은 내가 방장(호스트)인 방을 따라갑니다. 방을 만들면 자동으로 연결되고, 방이 없으면 「방송 대기」 화면이 나옵니다. 투명 배경이 기본이라 내용이 적은 장면은 비어 보일 수 있습니다.",
  },
  {
    icon: Volume2,
    title: "경매 효과음이 방송에 안 들어가요",
    body: "OBS 브라우저 소스 속성에서 「OBS를 통해 오디오 제어」를 켜야 소리가 방송으로 나갑니다. 꾸미기의 「화면 전환 · 효과음」에서 효과음이 켜져 있는지도 확인하세요.",
  },
  {
    icon: Gamepad2,
    title: "밴픽 화면이 안 떠요",
    body: "넥서스 데스크톱 앱이 켜져 있고 방송하는 계정으로 로그인돼 있어야 합니다. 조작 패널에 「앱 밴픽 수신 중」이 뜨는지 보고, 「밴픽 자동 전환」이 꺼져 있다면 켜거나 「밴픽」 장면을 직접 누르세요.",
  },
  {
    icon: Type,
    title: "밴픽 화면에 이름이 「선수」로 나와요",
    body: "롤 클라이언트가 그 자리의 이름을 알려 주지 않았고, 넥서스에 연결된 롤 계정으로도 찾지 못한 선수입니다. 참가자가 넥서스에 롤 계정을 연결해 두었는지 확인해 보세요.",
  },
  {
    icon: Link2,
    title: "방송 링크를 잃어버렸어요 / 링크가 노출됐어요",
    body: "링크는 발급할 때 한 번만 보여 줍니다. 연결 탭에서 「토큰 재생성」을 누르면 새 링크가 나오고 예전 링크는 바로 못 쓰게 됩니다. OBS 의 주소도 새 링크로 바꿔 주세요.",
  },
];

function StreamingGuidePage() {
  return (
    <GuidePageLayout
      icon={Radio}
      title="방송 (스트리머용)"
      description="넥서스 내전을 방송에 내보내는 방법입니다. 처음 한 번 OBS 에 링크를 넣어 두면, 그다음부터는 방을 만들기만 해도 경매·밴픽·대진표·결과 화면이 방송에 나옵니다."
    >
      {/* 맨 위 요약 — 처음 하는 스트리머가 무엇부터 해야 하는지 세 걸음으로 */}
      <section className="rounded-[28px] bg-gradient-to-br from-accent-primary/[0.16] via-bg-secondary to-bg-secondary p-6 shadow-[0_16px_50px_rgb(0_0_0/0.12)] md:p-8">
        <p className="text-sm font-bold text-accent-primary">
          처음 한 번만 하면 되는 것
        </p>
        <h2 className="mt-2 break-keep text-2xl font-black tracking-[-0.035em] text-text-primary md:text-3xl">
          채널 등록 → OBS 에 링크 넣기 → 조작 패널 열기
        </h2>
        <p className="mt-3 max-w-3xl break-keep text-sm leading-7 text-text-secondary md:text-base">
          모든 설정은 사이트 위쪽 메뉴의{" "}
          <Link
            href="/streaming"
            className="font-semibold text-accent-primary hover:underline"
          >
            방송
          </Link>
          에 모여 있습니다. 탭은 네 개입니다 — 스트리머(방송 중인 사람 목록),
          조작, 꾸미기, 연결.
        </p>
        <ol className="mt-6 grid gap-2 sm:grid-cols-3">
          {[
            ["연결 탭", "방송 채널을 등록합니다. 조작·꾸미기 탭이 열립니다."],
            [
              "연결 탭",
              "방송 토큰을 발급하고 링크를 OBS 브라우저 소스에 넣습니다.",
            ],
            ["조작 탭", "방송 중에 장면을 바꾸고 문구·카드를 띄웁니다."],
          ].map(([where, text], i) => (
            <li key={text} className="rounded-2xl bg-bg-primary/45 p-4">
              <p className="flex items-center gap-2 whitespace-nowrap font-bold text-text-primary">
                <span className="flex h-6 w-6 flex-none items-center justify-center rounded-md bg-accent-primary text-xs font-black text-accent-on">
                  {i + 1}
                </span>
                {where}
              </p>
              <p className="mt-1.5 text-sm leading-6 text-text-secondary">
                {text}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <GuideSection
        title="1. 방송 채널 등록하기"
        description="방송 → 연결 탭의 「방송 채널」에서 합니다. 채널을 하나라도 등록하면 스트리머로 인식되어 조작·꾸미기 탭을 쓸 수 있습니다."
      >
        <div className="space-y-5">
          <GuideFigure
            src="/images/guide/streaming-channel.webp"
            alt="방송 메뉴 연결 탭의 방송 채널 칸. 방송 게임 선택, 치지직 공식 계정 연결, SOOP 채널 인증, 등록된 채널 목록이 보인다."
            width={1600}
            height={750}
            caption="연결 탭 「방송 채널」 — 등록된 채널 옆에 「인증됨」이 붙어 있으면 방송을 켰을 때 LIVE 로 표시됩니다."
          />
          <BulletList>
            <Bullet>
              <strong className="text-text-primary">치지직</strong> —
              「치지직으로 연결」을 누르고 로그인하면 끝납니다. 채널 소개를 고칠
              필요가 없습니다.
            </Bullet>
            <Bullet>
              <strong className="text-text-primary">SOOP</strong> — 「SOOP 채널
              등록」을 누르면 인증 코드가 나옵니다. 방송국 제목에 코드를 잠깐
              넣어 확인하고, 인증이 끝나면 지워도 됩니다.
            </Bullet>
            <Bullet>
              <strong className="text-text-primary">유튜브 등</strong> — 아래
              입력칸에서 플랫폼을 고르고 채널 주소를 넣어 「추가」를 누릅니다.
            </Bullet>
            <Bullet>
              「연결할 채널의 방송 게임」에서 고른 게임의 스트리머 목록에 내
              채널이 나옵니다.
            </Bullet>
          </BulletList>
        </div>
      </GuideSection>

      <GuideSection
        title="2. OBS 에 방송 화면 넣기"
        description="같은 연결 탭의 「방송 오버레이 (OBS)」에서 링크를 받아 OBS 브라우저 소스로 넣습니다. 한 번 넣어 두면 방을 새로 만들 때마다 링크를 바꿀 필요가 없습니다."
      >
        <div className="space-y-5">
          <ol className="grid gap-3 lg:grid-cols-3">
            <GuideStep number={1} title="방송 토큰 발급">
              「방송 토큰 발급」을 누르면 링크 네 가지가 나옵니다. 잘 모르겠으면{" "}
              <strong>컨트롤 모드</strong>의 「복사」만 누르세요.
            </GuideStep>
            <GuideStep number={2} title="OBS 에 브라우저 소스 추가">
              OBS 의 소스 칸에서 + → <strong>브라우저</strong>를 고르고, URL 에
              복사한 링크를 붙여 넣습니다.
            </GuideStep>
            <GuideStep number={3} title="크기 맞추기">
              너비 <strong>1920</strong>, 높이 <strong>1080</strong>을 넣고
              확인합니다. 소스를 화면 전체에 맞춰 두면 됩니다.
            </GuideStep>
          </ol>

          <GuideFigure
            src="/images/guide/streaming-obs.webp"
            alt="연결 탭의 방송 오버레이 칸. OBS 등록 방법, 방송 조작 패널 열기 버튼, 컨트롤 모드·방 상태 자동·대진표·경기 중계 링크 복사 버튼, 토큰 재생성, 외부 조작 토큰이 보인다."
            width={1600}
            height={1448}
            caption="연결 탭 「방송 오버레이 (OBS)」 — 토큰을 발급한 직후의 모습입니다. 링크는 이때만 복사할 수 있습니다."
          />

          <div className="grid gap-2 sm:grid-cols-2">
            {OVERLAY_LINKS.map(([name, text]) => (
              <div key={name} className="rounded-2xl bg-bg-primary/35 p-4">
                <p className="whitespace-nowrap font-bold text-text-primary">
                  {name}
                </p>
                <p className="mt-1.5 text-sm leading-6 text-text-secondary">
                  {text}
                </p>
              </div>
            ))}
          </div>

          <BulletList>
            <Bullet>
              <strong className="text-text-primary">
                링크는 비밀번호처럼 다루세요.
              </strong>{" "}
              링크를 아는 사람은 누구나 내 방송 화면을 열 수 있습니다. 방송에
              주소가 비치지 않게 하고, 노출됐다면 「토큰 재생성」으로 바꿉니다.
            </Bullet>
            <Bullet>
              배경은 투명이 기본이라 게임 화면이나 캠 위에 얹을 수 있습니다.
              화면을 꽉 채우는 배경이 필요하면 링크 끝에{" "}
              <code className="rounded bg-bg-primary/60 px-1.5 py-0.5 text-[0.85em] text-text-primary">
                &amp;bg=opaque
              </code>
              를 붙입니다.
            </Bullet>
            <Bullet>
              효과음까지 방송에 내보내려면 브라우저 소스 속성에서 「OBS를 통해
              오디오 제어」를 켭니다.
            </Bullet>
          </BulletList>
        </div>
      </GuideSection>

      <GuideSection
        title="3. 방송에 나오는 화면"
        description="방이 진행되는 단계에 맞춰 아래 장면들이 나옵니다. 「자동」으로 두면 알아서 넘어가고, 조작 패널에서 원하는 장면을 직접 띄울 수도 있습니다."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SCENES.map(([key, name, text]) => (
            <GuideFigure
              key={key}
              src={`/images/guide/streaming-scene-${key}.webp`}
              alt={`방송 화면 — ${name} 장면`}
              width={960}
              height={540}
              caption={`${name} — ${text}`}
            />
          ))}
        </div>
      </GuideSection>

      <GuideSection
        title="4. 방송 중 조작하기"
        description="방송 → 조작 탭이 조작 패널입니다. 「별도 창으로 열기」로 창을 따로 띄워 OBS 옆에 두고 쓰면 편합니다."
      >
        <div className="space-y-5">
          <GuideFigure
            src="/images/guide/streaming-control.webp"
            alt="방송 조작 패널. 왼쪽 위에 지금 송출 중인 화면, 그 아래 장면 버튼과 중계 경기 목록, 오른쪽에 즉석 연출·휴식 카운트다운·선수 카드·화면 문구·공지 문구 칸이 있다."
            width={1600}
            height={1422}
            caption="조작 패널 — 왼쪽 위가 지금 방송에 나가는 화면입니다. 빨간 테두리가 지금 켜져 있는 장면·연출입니다."
          />
          <div className="grid gap-2 md:grid-cols-2">
            {CONTROL_PARTS.map(([name, text]) => (
              <div key={name} className="rounded-2xl bg-bg-primary/35 p-4">
                <p className="font-bold text-text-primary break-keep">{name}</p>
                <p className="mt-1.5 text-sm leading-6 text-text-secondary">
                  {text}
                </p>
              </div>
            ))}
          </div>
          <BulletList>
            <Bullet>
              패널 오른쪽 위의 「OBS 링크 켜짐」은 방송 토큰이 살아 있다는
              뜻입니다. 「송출 중인 방 없음」이 보이면 내가 방장인 방을 만드세요
              — 만들면 자동으로 연결됩니다.
            </Bullet>
            <Bullet>
              장면 버튼은 <strong>컨트롤 모드</strong> 링크를 넣은 OBS 소스에
              적용됩니다. 「방 상태 자동」·「대진표」·「경기 중계」 링크는
              정해진 화면만 보여 줍니다.
            </Bullet>
          </BulletList>
        </div>
      </GuideSection>

      <GuideSection
        title="5. 화면 꾸미기"
        description="방송 → 꾸미기 탭에서 색·로고·배경·전환·효과음·이름 표시를 바꿉니다. 왼쪽 미리보기에서 장면을 바꿔 가며 확인하고, 「저장」을 누르면 방송 중인 화면에도 바로 반영됩니다."
      >
        <div className="space-y-5">
          <GuideFigure
            src="/images/guide/streaming-appearance.webp"
            alt="방송 화면 꾸미기. 왼쪽에 장면 탭과 미리보기, 그 아래 빠른 설정과 색, 오른쪽에 이 장면·색과 로고·보여줄 요소·배경 크기 글꼴·화면 전환 효과음·이름 표시 칸이 있다."
            width={1600}
            height={1000}
            caption="꾸미기 — 미리보기 위의 탭(경매·대기실·밴픽…)으로 장면을 바꿔 가며 봅니다."
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <InfoCard
              icon={Palette}
              title="색 · 로고"
              description="강조색과 블루·레드 팀 색, 내 로고. 「빠른 설정」의 기본·미니멀·화려하게로 한 번에 바꿀 수도 있습니다."
            />
            <InfoCard
              icon={SlidersHorizontal}
              title="보여줄 요소"
              description="하단바, 경매의 남은 선수 목록·입찰 기록·매물 선수 내전 기록, 영문 머리글을 켜고 끕니다."
            />
            <InfoCard
              icon={MonitorPlay}
              title="배경 · 크기 · 글꼴"
              description="배경 효과(투명 포함)나 직접 올린 이미지(1920×1080 권장, 최대 5MB), 전체 크기 배율, 글꼴."
            />
            <InfoCard
              icon={Clapperboard}
              title="화면 전환 · 효과음"
              description="장면이 바뀔 때의 전환 효과와 속도, 내 전환 영상(투명 배경 WebM, 최대 20MB), 경매 효과음과 볼륨."
            />
            <InfoCard
              icon={Type}
              title="이름 표시"
              description="선수 이름을 사이트 닉네임·Riot ID·둘 다 중에서, 팀 이름을 팀 이름·팀장 이름 중에서 고릅니다."
            />
            <InfoCard
              icon={RefreshCw}
              title="되돌리기 · 기본값으로"
              description="「되돌리기」는 저장하기 전 상태로, 「기본값으로」는 처음 설정으로 돌립니다."
            />
          </div>
        </div>
      </GuideSection>

      <GuideSection
        title="6. 실시간 밴픽 화면"
        description="롤 챔피언 선택 과정을 방송 화면에 그대로 보여 줍니다. 롤 클라이언트의 정보를 읽어야 해서 넥서스 데스크톱 앱(윈도우 10·11)이 필요합니다."
      >
        <div className="space-y-5">
          <GuideFigure
            src="/images/guide/streaming-scene-banpick.webp"
            alt="방송 밴픽 화면. 양쪽에 블루·레드 팀 선수 다섯 줄씩, 가운데에 남은 시간과 밴 목록이 있다. 지금 픽 차례인 선수의 줄만 테두리가 켜져 있고 고르는 중인 챔피언이 흐리게 보인다."
            width={1600}
            height={900}
            caption="밴픽 장면 — 지금 픽 차례인 선수(오른쪽 네 번째 줄)만 고르는 중인 챔피언이 흐리게 보입니다."
          />
          <ol className="grid gap-3 lg:grid-cols-3">
            <GuideStep number={1} title="앱 받기">
              <Link
                href="/download"
                className="font-semibold text-accent-primary hover:underline"
              >
                넥서스 데스크톱 앱
              </Link>
              을 설치합니다. 「Windows의 PC 보호」 창이 뜨면 추가 정보 → 실행을
              누릅니다.
            </GuideStep>
            <GuideStep number={2} title="방송 계정으로 로그인">
              앱에서 방송하는 넥서스 계정으로 로그인합니다. 롤 클라이언트를 켜고
              그 판 로비에 들어가 있으면 됩니다(관전석도 됩니다).
            </GuideStep>
            <GuideStep number={3} title="나머지는 자동">
              챔피언 선택이 시작되면 방송 화면이 밴픽 장면으로 넘어가고, 게임
              로딩이 시작되면 최종 밴픽을 잠깐 보여 준 뒤 원래 장면으로
              돌아갑니다.
            </GuideStep>
          </ol>
          <BulletList>
            <Bullet>
              <strong className="text-text-primary">
                차례 전에 올려 둔 챔피언은 방송에 나가지 않습니다.
              </strong>{" "}
              고르는 중인 챔피언은 지금 픽 차례인 선수 것만 보입니다. 방송을
              보는 상대 팀에게 픽이 미리 새지 않게 하기 위해서입니다.
            </Bullet>
            <Bullet>
              자동으로 넘어가는 게 싫으면 조작 패널 「즉석 연출」의 「밴픽 자동
              전환」을 끄고, 필요할 때 「밴픽」 장면을 직접 누릅니다.
            </Bullet>
            <Bullet>
              앱은 롤 클라이언트를 읽기만 합니다. 픽·밴·수락을 대신 누르지 않고,
              랭크 게임에서 가려진 이름을 드러내지 않습니다.
            </Bullet>
          </BulletList>

          <GuideFigure
            src="/images/guide/streaming-names.webp"
            alt="꾸미기의 이름 표시 칸. 선수 이름, 밴픽 화면 선수 이름(숨김·사이트 닉네임·롤 닉네임·둘 다), 팀 이름 선택 버튼이 있고 왼쪽 미리보기에 밴픽 장면이 보인다."
            width={1600}
            height={1000}
            caption="꾸미기 「이름 표시」 → 「밴픽 화면 선수 이름」에서 밴픽 장면의 이름 표기를 따로 정합니다."
          />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {DRAFT_NAME_MODES.map(([name, text]) => (
              <div key={name} className="rounded-2xl bg-bg-primary/35 p-4">
                <p className="whitespace-nowrap font-bold text-text-primary">
                  {name}
                </p>
                <p className="mt-1.5 text-sm leading-6 text-text-secondary">
                  {text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </GuideSection>

      <GuideSection
        title="7. 스트림덱 같은 외부 장비로 장면 바꾸기"
        description="조작 패널을 누르는 대신 버튼 장비나 스크립트로 장면을 바꿀 수 있습니다. 필요한 분만 보세요."
      >
        <div className="grid gap-3 md:grid-cols-[auto_1fr] md:items-start">
          <span className="hidden h-12 w-12 items-center justify-center rounded-xl bg-accent-primary/10 text-accent-primary md:flex">
            <Keyboard className="h-6 w-6" />
          </span>
          <BulletList>
            <Bullet>
              연결 탭 맨 아래 「외부 조작 토큰」에서 「조작 토큰 발급」을
              누릅니다. 방송 링크와는 다른, 장면만 바꿀 수 있는 제한된
              토큰입니다.
            </Bullet>
            <Bullet>
              명령 버튼(auto·bracket·match 등)을 누르면 그 장면으로 바꾸는 요청
              예시가 복사됩니다. Stream Deck·Ulanzi 같은 장비의 버튼에 그대로
              등록합니다.
            </Bullet>
            <Bullet>
              OBS 에는 <strong>컨트롤 모드</strong> 링크가 들어가 있어야 합니다.
            </Bullet>
          </BulletList>
        </div>
      </GuideSection>

      <GuideSection title="잘 안 될 때">
        <div className="grid gap-3 md:grid-cols-2">
          {TROUBLES.map(({ icon: Icon, title, body }) => (
            <article key={title} className="rounded-2xl bg-bg-primary/35 p-5">
              <h3 className="flex items-start gap-2.5 font-bold text-text-primary">
                <Icon className="mt-0.5 h-5 w-5 flex-none text-accent-primary" />
                <span className="break-keep">{title}</span>
              </h3>
              <p className="mt-2 text-sm leading-7 text-text-secondary">
                {body}
              </p>
            </article>
          ))}
        </div>
      </GuideSection>

      <GuideSection
        title="방송 전 확인 목록"
        description="방송을 켜기 전에 한 번 훑어보세요."
      >
        <BulletList>
          <Bullet>
            OBS 브라우저 소스에서 「현재 페이지 캐시 새로 고침」을 한 번 눌렀다.
          </Bullet>
          <Bullet>
            내가 방장인 방을 만들었고, 조작 패널에 방 제목이 보인다.
          </Bullet>
          <Bullet>조작 패널을 별도 창으로 띄워 OBS 옆에 두었다.</Bullet>
          <Bullet>
            밴픽 화면을 쓸 거라면 넥서스 데스크톱 앱이 켜져 있고 로그인돼 있다.
          </Bullet>
          <Bullet>방송 링크나 조작 토큰이 방송 화면에 비치지 않는다.</Bullet>
        </BulletList>
      </GuideSection>
    </GuidePageLayout>
  );
}

export default function GuidePage() {
  return <StreamingGuidePage />;
}
