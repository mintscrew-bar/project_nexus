"use client";

/**
 * 프로필 「챔피언」 탭 — 많이 한 셋은 그림 카드로 크게, 나머지는 표.
 *
 * 2026-12-19 시안 셋(표 하나 / 그림 카드 / 두 줄 격자) 가운데 그림 카드(B)를 골랐고,
 * 카드 아래 승·패 막대는 뺐다(B-가) — 승률·판수·승패가 이미 글자로 있어 막대가 보태는 게 없었다.
 *
 * - 상자 속 상자를 두지 않는다: 그림 카드 셋 + 표 한 묶음, 묶음마다 바탕 하나.
 * - 폭은 화면이 아니라 놓인 칸 기준(container query, 560px) — 앱 프로필 오른쪽 칸은 736px,
 *   폰은 328px. 좁으면 그림 카드의 글자를 여러 줄로 쌓고, 표는 판수·승패를 이름 아래로 내린다.
 *   Tailwind 는 소스 글자로 클래스를 찾으니 `[@container(min-width:560px)]:` 를 변수로 빼지 않는다.
 */

import { getChampionKoreanName } from "@nexus/types";
import { ChampionImage } from "@/components/ChampionImage";
import {
  kdaTone,
  summarize,
  winRateTone,
  type ChampionStat,
} from "@/components/matches/ChampionStatsCard";
import { CHAMPION_ID_TO_KEY } from "@/lib/ddragon-champion-ids";
import { cn } from "@/lib/utils";

/** 그림 카드로 보여 줄 챔피언 수 */
const FEATURED = 3;

/**
 * Data Dragon 챔피언 키. 전적의 챔피언 이름은 키와 대소문자가 다른 것이 있어(FiddleSticks)
 * 숫자 ID 로 찾는다 — 아이콘·한글 이름 표가 이 키를 쓴다.
 */
const championKey = (stat: ChampionStat) =>
  CHAMPION_ID_TO_KEY[stat.championId] ?? stat.championName;

/**
 * 챔피언 가운데 맞춤 그림 — 버전 없는 주소라 패치가 지나도 그대로 쓴다.
 * 피들스틱만 그림 파일 이름이 키와 다르다(FiddleSticks_0.jpg, 키로 부르면 403 — 2026-12-19 확인).
 */
const artUrl = (stat: ChampionStat) => {
  const key = championKey(stat);
  return `https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${
    key === "Fiddlesticks" ? "FiddleSticks" : key
  }_0.jpg`;
};

/** 표의 열: 챔피언 | 판수·승패(넓을 때만) | 승률 | KDA | 분당 CS */
const COLUMNS = cn(
  "grid items-center gap-x-3 px-3",
  "grid-cols-[minmax(0,1fr)_40px_52px_40px]",
  "[@container(min-width:560px)]:grid-cols-[minmax(0,1fr)_110px_48px_60px_52px]",
);

export function ChampionGallery({ stats }: { stats: ChampionStat[] }) {
  const totalGames = stats.reduce((sum, stat) => sum + stat.games, 0);
  const featured = stats.slice(0, FEATURED);
  const rest = stats.slice(FEATURED);

  return (
    <div className="min-w-0 [container-type:inline-size]">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-text-secondary">내전 챔피언</h2>
        {stats.length > 0 && (
          <span className="text-xs tabular-nums text-text-tertiary">
            {stats.length}챔피언 · {totalGames}판
          </span>
        )}
      </div>

      {featured.length === 0 ? (
        <p className="py-8 text-center text-sm text-text-secondary">
          상세 기록이 수집된 내전이 아직 없습니다
        </p>
      ) : (
        <>
          {/* 많이 한 챔피언 — 그림 카드. 챔피언이 셋보다 적으면 있는 만큼 폭을 나눠 쓴다 */}
          <div
            className="grid gap-2"
            style={{
              gridTemplateColumns: `repeat(${featured.length}, minmax(0, 1fr))`,
            }}
          >
            {featured.map((stat) => {
              const s = summarize(stat);
              return (
                <div
                  key={stat.championId}
                  className="relative h-[168px] overflow-hidden rounded-xl bg-bg-secondary"
                >
                  <div
                    aria-hidden
                    className="absolute inset-0 bg-cover"
                    style={{
                      backgroundImage: `url(${artUrl(stat)})`,
                      backgroundPosition: "center 18%",
                    }}
                  />
                  {/* 글자가 그림 위에서도 읽히게 아래를 어둡게 */}
                  <div
                    aria-hidden
                    className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent"
                  />
                  <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3">
                    <p className="truncate text-sm font-black text-white sm:text-base">
                      {getChampionKoreanName(championKey(stat))}
                    </p>
                    {/* 좁으면 승률 / 판수·승패 / KDA 를 한 줄씩, 넓으면 한 줄에 */}
                    <div
                      className={cn(
                        "mt-0.5 text-[11px] tabular-nums text-white/75",
                        "[@container(min-width:560px)]:flex [@container(min-width:560px)]:items-baseline [@container(min-width:560px)]:gap-2 [@container(min-width:560px)]:text-xs",
                      )}
                    >
                      <p className="text-lg font-black leading-tight text-white">
                        {s.winRate}%
                      </p>
                      <p className="whitespace-nowrap">
                        {stat.games}판 {stat.wins}승 {stat.losses}패
                      </p>
                      <p
                        className={cn(
                          "whitespace-nowrap font-bold text-accent-gold",
                          "[@container(min-width:560px)]:ml-auto",
                        )}
                        title={`판당 ${s.kdaDetail}`}
                      >
                        KDA {s.kdaText}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 나머지 — 표 한 묶음 */}
          {rest.length > 0 && (
            <div className="mt-2 overflow-hidden rounded-xl bg-bg-secondary">
              <div
                className={cn(
                  COLUMNS,
                  "py-1.5 text-[11px] font-medium text-text-tertiary",
                )}
              >
                <span>챔피언</span>
                <span
                  className={cn(
                    "hidden text-right",
                    "[@container(min-width:560px)]:block",
                  )}
                >
                  판수 · 승패
                </span>
                <span className="text-right">승률</span>
                <span className="text-right">KDA</span>
                <span className="whitespace-nowrap text-right">분당 CS</span>
              </div>
              <ul>
                {rest.map((stat) => {
                  const s = summarize(stat);
                  const record = `${stat.games}판 · ${stat.wins}승 ${stat.losses}패`;
                  return (
                    <li key={stat.championId} className={cn(COLUMNS, "py-1.5")}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ChampionImage
                          championKey={championKey(stat)}
                          size={30}
                          className="shrink-0 rounded-md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-text-primary">
                            {getChampionKoreanName(championKey(stat))}
                          </p>
                          <p
                            className={cn(
                              "whitespace-nowrap text-[11px] tabular-nums text-text-tertiary",
                              "[@container(min-width:560px)]:hidden",
                            )}
                          >
                            {record}
                          </p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          "hidden whitespace-nowrap text-right text-xs tabular-nums text-text-tertiary",
                          "[@container(min-width:560px)]:block",
                        )}
                      >
                        {record}
                      </span>
                      <span
                        className={cn(
                          "text-right text-sm font-extrabold tabular-nums",
                          winRateTone(s.winRate, stat.games),
                        )}
                      >
                        {s.winRate}%
                      </span>
                      <span
                        className={cn(
                          "text-right text-sm font-bold tabular-nums",
                          kdaTone(s.ratio),
                        )}
                        title={`판당 ${s.kdaDetail}`}
                      >
                        {s.kdaText}
                      </span>
                      <span className="text-right text-sm tabular-nums text-text-secondary">
                        {s.csPerMin}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
