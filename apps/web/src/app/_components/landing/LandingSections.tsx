// 종합 홈 랜딩 본문 (2026-12-16 개편). 글은 전부 서버에서 그려 검색봇에도 그대로 나간다.
import Image from "next/image";
import Link from "next/link";
import { DEFAULT_GAME, GAMES } from "@nexus/types";
import { AdSlotCard } from "@/components/ads/AdSlot";
import { GameEntryLink } from "@/components/games/GameEntryLink";
import { LiveStreamersSection } from "@/components/home/LiveStreamersSection";
import { DEFAULT_GAME_PREFIX } from "@/lib/game-links";
import { cn } from "@/lib/utils";
import { HeroDeck } from "./HeroDeck";
import { RiseOnScroll } from "./RiseOnScroll";
import styles from "./landing.module.css";

/**
 * 팀 편성 방식 네 가지 — 방을 만들 때 고른다.
 * 설명은 가이드(팀 구성 방식)와 같은 내용이다.
 */
const TEAM_MODES = [
  { name: "경매", text: "팀장이 포인트로 입찰하고 최고가 팀이 영입" },
  {
    name: "스네이크 드래프트",
    text: "사다리로 순서를 정하고 팀장이 한 명씩 지명",
  },
  {
    name: "자동 밸런스",
    text: "라인별 티어와 내전 기록으로 팀과 라인까지 편성",
  },
  { name: "자유 팀 선택", text: "참가자가 로비에서 직접 팀 고르기" },
];

/**
 * 데스크톱 앱이 **지금 실제로 하는 일**만 적는다.
 * 밴픽 정찰(상대 모스트 보기)은 아직 없는 기능이라 넣지 않는다 — 생기면 여기에 더한다.
 */
const APP_FEATURES = [
  {
    name: "결과 화면 자동",
    text: "사설방 게임이 끝나면 앱이 결과 화면으로 이동",
  },
  {
    name: "OBS, 프릭샷 오버레이",
    text: "밴과 픽, 경기 결과를 방송 오버레이에 실시간 표시",
  },
  { name: "친구 롤 활동", text: "친구창에 밴픽 중, 게임 중 12분처럼 표시" },
  {
    name: "사이트 그대로",
    text: "방 참가, 경매, 대진표, 결과 보고까지 앱 창에서",
  },
];

/** 친구창을 본뜬 예시. 상태 글 형식은 친구창(friend-activity.ts)과 같다. */
const FRIEND_ROWS = [
  { name: "라임소다", status: "게임 중 · 사설방 12분", tone: styles.stLive },
  { name: "딸기라떼", status: "밴픽 중 · 사설방", tone: styles.stDraft },
  { name: "흑임자", status: "방 참가 중 · 클랜 정기전", tone: undefined },
];

/** 3D 앱 아이콘의 겹 수. 겹마다 3px 씩 뒤로 물려 두께를 만든다. */
const ICON_LAYERS = 12;

export function LandingSections() {
  const gameSlug = GAMES[DEFAULT_GAME].slug;

  return (
    <div className={styles.page}>
      {/* ── 첫 화면: 경매로 팀 짜기 ── */}
      <section className={cn(styles.wrap, styles.hero)}>
        <div className={styles.heroGrid}>
          <div className={styles.pitch}>
            <h1>
              경매 한 판으로
              <br />
              끝나는
              <br />
              내전 팀 짜기
            </h1>
            <p>
              티어를 하나씩 물어보고 표로 밸런스를 맞추던 일 없이, 이젠 팀장이
              포인트로 선수를 입찰하면 팀이 정해져요.
            </p>
            <div className={styles.cta}>
              {/* 로그인 전이면 로그인을 거쳐, 로그인했으면 바로 롤 홈으로 간다 */}
              <GameEntryLink slug={gameSlug} className={styles.btn}>
                내전 방 만들기
              </GameEntryLink>
              <Link
                href={`${DEFAULT_GAME_PREFIX}/tournaments`}
                className={styles.link}
              >
                열린 내전 둘러보기
              </Link>
            </div>
          </div>
          <HeroDeck />
        </div>
      </section>

      <div className={styles.night}>
        {/* 방송 중인 스트리머가 있을 때만 나타난다 (없으면 섹션째 렌더 안 함) */}
        <LiveStreamersSection className="mx-auto max-w-[1280px] px-6 pt-12" />

        {/* ── 실제 화면: 경매 · 대진표 · 전적 ── */}
        <section className={cn(styles.wrap, styles.real)}>
          <div className={styles.realHead}>
            <h2>
              지금 매물과 입찰가,
              <br />
              모두가 같은 화면에서
            </h2>
            <p>
              누가 얼마를 불렀는지 채팅으로 되물을 필요 없어요. 매물의 티어와
              라인, 팀마다 남은 포인트와 남은 시간이 방에 있는 모두에게 똑같이
              보여요.
            </p>
          </div>

          <div className={styles.tiltbox}>
            <RiseOnScroll className={styles.stagebox}>
              <div className={cn(styles.shot, styles.board)}>
                <Image
                  src="/images/landing/auction-board.webp"
                  alt="넥서스 경매 화면의 가운데 판. 경매 중인 선수의 티어와 라인별 점수, 내전 승률, 남은 시간, 최고 입찰 650G와 입찰 버튼이 보인다."
                  width={1600}
                  height={1480}
                  sizes="(max-width: 700px) 100vw, 740px"
                />
              </div>
              <div className={cn(styles.shot, styles.teams)}>
                <Image
                  src="/images/landing/auction-teams.webp"
                  alt="넥서스 경매 화면의 팀 요약. 네 팀의 남은 포인트와 뽑은 선수, 남은 자리가 보이고 최고 입찰 팀이 강조돼 있다."
                  width={752}
                  height={1276}
                  sizes="(max-width: 700px) 68vw, 390px"
                />
              </div>
            </RiseOnScroll>
          </div>

          <div className={styles.pair}>
            <article>
              <div className={styles.shot}>
                <Image
                  src="/images/landing/bracket.webp"
                  alt="넥서스 대진표 화면. 3판 2선승 준결승 두 경기가 진행 중이고 팀마다 블루와 레드 진영, 세트 점수가 보인다."
                  width={1760}
                  height={904}
                  sizes="(max-width: 1000px) 100vw, 600px"
                />
              </div>
              <h3>팀이 정해지면 대진표는 알아서</h3>
              <p>
                대진을 따로 그릴 필요 없어요. 몇 판 선승인지 함께 나오고, 진영은
                팀장 가위바위보로 정해요.
              </p>
            </article>
            <article>
              <div className={styles.shot}>
                <Image
                  src="/images/landing/match.webp"
                  alt="넥서스 경기 결과 화면. 20 대 65 점수와 이긴 팀 선수 다섯 명의 KDA, CS, 골드, 딜량, MVP 표시가 보인다."
                  width={1948}
                  height={1272}
                  sizes="(max-width: 1000px) 100vw, 600px"
                />
              </div>
              <h3>판마다 쌓이는 내전 전적</h3>
              <p>
                KDA, CS, 딜량, MVP가 경기마다 남아요. 지난 내전에서 누가
                잘했는지 기억에 기댈 필요 없어요.
              </p>
            </article>
          </div>

          <div className={styles.ways}>
            <p className={styles.aside}>
              <b>경매가 부담스럽다면</b> 스네이크 드래프트나 자동 밸런스도
              있어요. 방을 만들 때 고르면 돼요.
            </p>
            <ul className={styles.cols}>
              {TEAM_MODES.map((mode) => (
                <li key={mode.name}>
                  <h3>{mode.name}</h3>
                  <p>{mode.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      {/* ── 꾸미기: 메달로 바꾸는 로비 카드 ── */}
      <section className={cn(styles.wrap, styles.deco)}>
        <div className={styles.decoCopy}>
          <h2>
            내전을 뛰면 쌓이는 메달,
            <br />
            메달로 바꾸는 내 카드
          </h2>
          <p>
            내전을 끝까지 하면 메달이 쌓여요. 모은 메달로 로비 카드와 프로필을
            꾸밀 수 있어요. 아래 로비 카드의 배경이 꾸미기예요.
          </p>
        </div>
        <figure className={styles.lobby}>
          <div className={styles.lobbyScroll}>
            <Image
              src="/images/landing/lobby-cards.webp"
              alt="넥서스 로비의 참가자 카드 열 장. 맨 앞 기본 카드 옆으로 슬라임, 유령, 벚꽃, 불꽃, 검, 번개, 묵룡 같은 카드 장식을 단 카드가 놓여 있다."
              width={2240}
              height={912}
              sizes="(max-width: 700px) 760px, 1232px"
            />
          </div>
          <figcaption>
            실제 로비 카드. 맨 앞이 기본 카드, 카드 장식은 250메달부터.
          </figcaption>
        </figure>
      </section>

      {/* ── 데스크톱 앱 ── */}
      <div className={styles.night}>
        <section className={cn(styles.wrap, styles.app)}>
          <div className={styles.appGrid}>
            <div className={styles.iconStage}>
              <figure className={styles.bc}>
                <div className={styles.shot}>
                  <Image
                    src="/images/landing/broadcast-result.webp"
                    alt="넥서스 방송 오버레이의 경기 결과 화면. 블루 팀과 레드 팀의 피해량, 받은 피해, CS, 시야 점수, 킬과 골드가 막대로 비교돼 있다."
                    width={1920}
                    height={1080}
                    sizes="(max-width: 900px) 100vw, 660px"
                  />
                </div>
                <figcaption>
                  게임이 끝나면 OBS, 프릭샷 오버레이에 뜨는 경기 결과. 미리보기
                  자료로 찍은 실제 화면.
                </figcaption>
              </figure>

              <div className={styles.icon3d} aria-hidden="true">
                {Array.from({ length: ICON_LAYERS }, (_, i) => {
                  // 뒤에서부터 그려 맨 앞 겹이 마지막에 놓이게 한다
                  const depth = ICON_LAYERS - 1 - i;
                  return (
                    <Image
                      key={depth}
                      src="/images/nexus.png"
                      alt=""
                      width={112}
                      height={112}
                      className={depth ? styles.iconSide : undefined}
                      style={{ transform: `translateZ(${-depth * 3}px)` }}
                    />
                  );
                })}
              </div>

              <div className={styles.friends}>
                <h3>친구</h3>
                <ul>
                  {FRIEND_ROWS.map((row) => (
                    <li key={row.name}>
                      <b>{row.name}</b>
                      <span className={cn(styles.st, row.tone)}>
                        {row.status}
                      </span>
                    </li>
                  ))}
                </ul>
                <em>앱 화면을 본뜬 예시</em>
              </div>
            </div>

            <div className={styles.appCopy}>
              <h2>
                켜 두기만 하면
                <br />
                결과 화면까지 알아서
              </h2>
              <p>
                롤 클라이언트를 따로 연결할 필요 없어요. 데스크톱 앱을 켜 두면
                알아서 연결되고, 내전이 끝나는 순간 결과 화면이 떠요. OBS,
                프릭샷 오버레이에는 밴픽과 경기 결과가 실시간으로 나가요.
              </p>
              <div className={styles.cta}>
                <Link
                  href="/download"
                  className={cn(styles.btn, styles.btnLight)}
                >
                  설치 파일 받기
                </Link>
                <small>윈도우 전용이에요. 롤 클라이언트는 읽기만 해요.</small>
              </div>
            </div>
          </div>

          <ul className={cn(styles.cols, styles.feats)}>
            {APP_FEATURES.map((feature) => (
              <li key={feature.name}>
                <h3>{feature.name}</h3>
                <p>{feature.text}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* ── 마지막: 방 만들기 ── */}
      <section className={cn(styles.wrap, styles.last)}>
        <h2>
          오늘 밤 내전,
          <br />
          방부터 만들어 보세요
        </h2>
        <div className={styles.lastCta}>
          <GameEntryLink slug={gameSlug} className={styles.btn}>
            내전 방 만들기
          </GameEntryLink>
          <span>10명부터 40명까지 열 수 있어요.</span>
        </div>
      </section>

      <section className={cn(styles.wrap, styles.adStrip)}>
        <div className="mx-auto max-w-4xl">
          <AdSlotCard slotKey="landing" minHeight={100} />
        </div>
      </section>
    </div>
  );
}
