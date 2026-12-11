"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  LiveGameBuffView,
  LiveGamePlayerView,
  LiveGameTeamView,
  LiveGameView,
} from "@nexus/types";
import { useDdragonVersion } from "@/hooks/useDdragonVersion";
import { championIconUrl, itemIconUrl } from "@/lib/ddragon";
import { playerDisplayName, sideColor, useBroadcastLook } from "./look";
import {
  DRAGON_ICON,
  formatGameClock,
  formatGold,
  itemGold,
  laneSorted,
} from "../_live/live-game-rules";

/**
 * 롤 경기 중 화면(시안 live-ingame-overlay-mockups/animated.html 확정본) — 관전 화면 위에 투명하게 얹는다.
 *
 * - 상단: 떨어진 타일(팀 이름 · 드래곤·포탑 · 팀 골드) + 가운데 흰 판(양 팀 킬 · 시간 · 골드 차이)
 * - 하단: 라인별 블루·레드 마주보기(챔피언·레벨·주문·이름·KDA·CS·아이템), 가운데 라인 골드 차이
 * - 오른쪽 위: 진행 중인 바론·장로 버프(남은 시간 막대)
 * 골드는 아이템 가치 합 추정치. 처치 알림은 그리지 않는다(롤 자체 알림을 쓴다).
 * 롤 화면 자리(미니맵·왼쪽 챔피언 정보·선택한 챔피언 정보)는 비워 둔다.
 */

const DDRAGON = "https://ddragon.leagueoflegends.com/cdn";
const OBJECTIVE = (name: string) => `/broadcast/objectives/${name}.png`;
const BUFF_SEC = { baron: 180, elder: 150 } as const;

const CSS = `
.lg{--ink:#0d1117;--paper:#ecebe6;--num:"Barlow Condensed",Pretendard,sans-serif;--bk:rgba(13,17,23,.92);color:#fff}
.lg .n{font-family:var(--num);font-variant-numeric:tabular-nums}
.lg .tb{position:absolute;top:0;left:50%;transform:translateX(-50%);display:flex;align-items:flex-start;gap:4px}
.lg .tile{height:58px;background:var(--bk);display:flex;align-items:center;padding:0 16px;animation:lg-drop .45s cubic-bezier(.2,.8,.2,1) both}
.lg .cutL{clip-path:polygon(0 0,100% 0,100% 100%,14px 100%,0 calc(100% - 14px))}
.lg .cutR{clip-path:polygon(0 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%)}
.lg .nmT{width:190px;padding:0 14px}.lg .nmT.r{justify-content:flex-end}
.lg .nm{font-size:21px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lg .obT{gap:10px;font-size:17px;font-weight:500;color:#e8e8e8}
.lg .dots{display:inline-flex;gap:2px;align-items:center}.lg .dots img{width:22px;height:22px;filter:brightness(1.25) saturate(1.2);animation:lg-pop .45s cubic-bezier(.2,.8,.2,1) both}
.lg .tw{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.lg .goT{min-width:96px;justify-content:center}
.lg .tg{position:relative;font-size:26px;font-weight:600;line-height:1;transition:color .5s}
.lg .tg::after{content:"";position:absolute;left:0;right:0;bottom:-4px;height:2px;border-radius:2px;background:var(--lc);transform:scaleX(0);transition:transform .4s cubic-bezier(.2,.8,.2,1)}
.lg .tg.lead{color:#fff}.lg .tg.lead::after{transform:scaleX(1)}
.lg .tg.trail{color:rgba(255,255,255,.45)}
.lg .core{display:flex;height:66px;background:var(--paper);color:var(--ink);clip-path:polygon(0 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,12px 100%,0 calc(100% - 12px));animation:lg-drop .45s cubic-bezier(.2,.8,.2,1) both}
.lg .k{width:76px;display:flex;align-items:center;justify-content:center;font-size:52px;font-weight:700;line-height:1}
.lg .k span{display:inline-block;animation:lg-bump .5s ease-out}
.lg .clock{width:96px;display:flex;flex-direction:column;align-items:center;justify-content:center;border-left:1.5px solid rgba(13,17,23,.15);border-right:1.5px solid rgba(13,17,23,.15)}
.lg .clock b{font-size:28px;font-weight:600;line-height:1}.lg .clock span{font-size:15px;font-weight:700}
.lg .bt{position:absolute;bottom:0;left:50%;transform:translateX(-50%);display:flex;background:rgba(10,12,16,.92);box-shadow:0 -1px 0 rgba(255,255,255,.08);animation:lg-rise .55s cubic-bezier(.2,.8,.2,1) both}
.lg .half{padding:3px 12px}
.lg .rw{display:flex;align-items:center;gap:9px;height:38px;border-bottom:1px solid rgba(255,255,255,.06)}.lg .rw:last-child{border-bottom:0}
.lg .half.b .rw{flex-direction:row-reverse}
.lg .ch{position:relative;width:34px;height:34px;flex:none}
.lg .ch img{width:34px;height:34px;border-radius:4px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);transition:filter .4s}
.lg .ch::before{content:"";position:absolute;left:3px;right:3px;bottom:-3px;height:2px;border-radius:2px;background:var(--c);opacity:.85}
.lg .ch .lv{position:absolute;bottom:-2px;min-width:16px;height:15px;border-radius:4px;font-size:10px;font-weight:700;background:#0a0c10;color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 1px rgba(255,255,255,.14)}
.lg .half.b .ch .lv{left:-4px}.lg .half.r .ch .lv{right:-4px}
.lg .ch.dead img{filter:grayscale(1) brightness(.32)}
.lg .ch .rs{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700}
.lg .rw.dead .who{opacity:.45}
.lg .sp{display:flex;flex-direction:column;gap:2px}.lg .sp img{width:16px;height:16px;border-radius:3px}
.lg .who{width:104px;display:flex;flex-direction:column;gap:1px;line-height:1.15}.lg .half.b .who{align-items:flex-end}
.lg .who b{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:104px}
.lg .who span{font-size:13px;font-weight:500;color:#cfd3da}.lg .who span i{font-style:normal;color:rgba(255,255,255,.3);margin:0 1px}
.lg .cs{width:30px;text-align:center;font-size:13px;font-weight:500;color:rgba(255,255,255,.55)}
.lg .its{display:flex;gap:2px;align-items:center}.lg .half.b .its{flex-direction:row-reverse}
.lg .its img,.lg .its i{width:24px;height:24px;border-radius:3px}
.lg .its img{animation:lg-pop .45s cubic-bezier(.2,.8,.2,1) both}
.lg .its i{background:rgba(255,255,255,.04);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}
.lg .its .tr{border-radius:50%;margin:0 4px}
.lg .mid{width:84px;display:flex;flex-direction:column;padding:3px 0;background:rgba(0,0,0,.55);box-shadow:inset 1px 0 0 rgba(255,255,255,.06),inset -1px 0 0 rgba(255,255,255,.06)}
.lg .ld{position:relative;height:38px;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:600;border-bottom:1px solid rgba(255,255,255,.06)}.lg .ld:last-child{border-bottom:0}
.lg .ld .gl,.lg .ld .gr{position:absolute;top:0;bottom:0;width:75%;pointer-events:none;opacity:0;transition:opacity .25s ease-in}
.lg .ld .gl{left:0;background:linear-gradient(90deg,var(--bg),transparent)}
.lg .ld .gr{right:0;background:linear-gradient(270deg,var(--rg),transparent)}
.lg .ld .gl::before,.lg .ld .gr::before{content:"";position:absolute;top:7px;bottom:7px;width:3px;border-radius:2px;transform:scaleY(0);transition:transform .2s ease-in}
.lg .ld .gl::before{left:0;background:var(--blue)}.lg .ld .gr::before{right:0;background:var(--red)}
.lg .ld.lb .gl,.lg .ld.lr .gr{opacity:1;transition:opacity .35s ease-out .18s}
.lg .ld.lb .gl::before,.lg .ld.lr .gr::before{transform:scaleY(1);transition:transform .3s cubic-bezier(.2,.8,.2,1) .18s}
.lg .ld .num{position:relative}
.lg .bf{position:absolute;right:24px;width:290px;white-space:nowrap;background:var(--bk);padding:8px 12px 11px;display:flex;align-items:center;gap:10px;clip-path:polygon(0 0,100% 0,100% 100%,14px 100%,0 calc(100% - 14px));animation:lg-slide .5s cubic-bezier(.2,.8,.2,1) both}
.lg .bf img{width:30px;height:30px}
.lg .bf .tx{flex:1;display:flex;flex-direction:column;line-height:1.2}.lg .bf .tx b{font-size:16px;font-weight:600}.lg .bf .tx span{font-size:13px;font-weight:600}
.lg .bf .tm{font-size:28px;font-weight:600}
.lg .bf .pg{position:absolute;left:0;bottom:0;height:3px;transition:width 1s linear}
@keyframes lg-drop{from{transform:translateY(-110%)}to{transform:none}}
@keyframes lg-rise{from{transform:translate(-50%,110%)}to{transform:translate(-50%,0)}}
@keyframes lg-slide{from{transform:translateX(120%)}to{transform:none}}
@keyframes lg-pop{0%{transform:scale(0);opacity:0}60%{transform:scale(1.3);opacity:1}100%{transform:scale(1)}}
@keyframes lg-bump{0%{transform:scale(1)}30%{transform:scale(1.35);text-shadow:0 0 18px currentColor}100%{transform:scale(1)}}
`;

/** 아이템 번호 → 가격(Data Dragon item.json 의 gold.total). 못 받으면 빈 표 — 골드 칸이 0 으로 */
function useItemPrices(version: string) {
  const { data } = useQuery<Record<number, number>>({
    queryKey: ["broadcast-item-prices", version],
    queryFn: async () => {
      const res = await fetch(`${DDRAGON}/${version}/data/en_US/item.json`);
      if (!res.ok) return {};
      const json = (await res.json()) as {
        data: Record<string, { gold?: { total?: number } }>;
      };
      return Object.fromEntries(
        Object.entries(json.data).map(([id, item]) => [
          Number(id),
          item.gold?.total ?? 0,
        ]),
      );
    },
    staleTime: Infinity,
  });
  return data ?? {};
}

/** 받은 시각부터 흐르는 초 — 게임 시계·부활·버프 남은 시간을 1초 단위로 다시 그린다 */
function useElapsedSec(receivedAt: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return Math.max(0, (now - receivedAt) / 1000);
}

export function LiveGameHud({
  game,
  receivedAt,
}: {
  game: LiveGameView;
  receivedAt: number;
}) {
  const look = useBroadcastLook();
  const version = useDdragonVersion();
  const prices = useItemPrices(version);
  const elapsed = useElapsedSec(receivedAt);
  const gameTime = game.gameTime + elapsed;

  const blue = laneSorted(game.blue.players);
  const red = laneSorted(game.red.players);
  const gold = (players: LiveGamePlayerView[]) =>
    players.reduce((sum, p) => sum + itemGold(p.items, prices), 0);
  const blueGold = gold(blue);
  const redGold = gold(red);
  const goldDiff = blueGold - redGold;
  const blueColor = sideColor(look, "blue");
  const redColor = sideColor(look, "red");
  const vars = {
    "--blue": blueColor,
    "--red": redColor,
    "--bg": `${blueColor}61`,
    "--rg": `${redColor}61`,
  } as CSSProperties;
  const buffs = game.buffs.filter((b) => b.endsAt > gameTime);

  return (
    <div className="lg pointer-events-none relative h-full w-full" style={vars}>
      <style>{CSS}</style>
      {/* 숫자 글꼴(시안의 좁은 숫자) — 방송 오버레이 한 페이지에서만 쓴다 */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&display=swap"
      />

      {/* ── 상단 ── */}
      <div className="tb">
        <TeamTiles
          side="blue"
          team={game.blue}
          gold={blueGold}
          lead={goldDiff > 0}
          trail={goldDiff < 0}
        />
        <div className="core">
          <div className="k n" style={{ color: blueColor }}>
            <span key={game.blue.kills}>{game.blue.kills}</span>
          </div>
          <div className="clock">
            <b className="n">{formatGameClock(gameTime)}</b>
            <span
              className="n"
              style={{
                color:
                  goldDiff > 0
                    ? blueColor
                    : goldDiff < 0
                      ? redColor
                      : "#0d1117",
              }}
            >
              {goldDiff === 0 ? "—" : `+${formatGold(goldDiff)}`}
            </span>
          </div>
          <div className="k n" style={{ color: redColor }}>
            <span key={game.red.kills}>{game.red.kills}</span>
          </div>
        </div>
        <TeamTiles
          side="red"
          team={game.red}
          gold={redGold}
          lead={goldDiff < 0}
          trail={goldDiff > 0}
        />
      </div>

      {/* ── 오른쪽 위: 진행 중 버프 ── */}
      {buffs.map((buff, i) => (
        <BuffStrip
          key={`${buff.kind}-${buff.side}-${buff.startedAt}`}
          buff={buff}
          gameTime={gameTime}
          teamName={teamLabel(game, buff.side)}
          color={buff.side === "blue" ? blueColor : redColor}
          top={14 + i * 62}
        />
      ))}

      {/* ── 하단 정보판 ── */}
      <div className="bt">
        <div className="half b" style={{ "--c": blueColor } as CSSProperties}>
          {blue.map((p, i) => (
            <PlayerRow
              key={`b-${i}-${p.champion}`}
              player={p}
              version={version}
              elapsed={elapsed}
            />
          ))}
        </div>
        <div className="mid">
          {Array.from({ length: Math.max(blue.length, red.length) }, (_, i) => {
            const diff =
              itemGold(blue[i]?.items ?? [], prices) -
              itemGold(red[i]?.items ?? [], prices);
            return (
              <div
                key={i}
                className={`ld n ${diff > 0 ? "lb" : diff < 0 ? "lr" : ""}`}
              >
                <span className="gl" />
                <span className="gr" />
                <span className="num">
                  {diff === 0 ? "—" : `+${formatGold(diff)}`}
                </span>
              </div>
            );
          })}
        </div>
        <div className="half r" style={{ "--c": redColor } as CSSProperties}>
          {red.map((p, i) => (
            <PlayerRow
              key={`r-${i}-${p.champion}`}
              player={p}
              version={version}
              elapsed={elapsed}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function teamLabel(game: LiveGameView, side: "blue" | "red") {
  return game[side].teamName ?? (side === "blue" ? "블루 팀" : "레드 팀");
}

function TeamTiles({
  side,
  team,
  gold,
  lead,
  trail,
}: {
  side: "blue" | "red";
  team: LiveGameTeamView;
  gold: number;
  lead: boolean;
  trail: boolean;
}) {
  const look = useBroadcastLook();
  const color = sideColor(look, side);
  const name = (
    <div className={`tile nmT ${side === "blue" ? "cutL" : "cutR r"}`}>
      <span className="nm" style={{ color }}>
        {team.teamName ?? (side === "blue" ? "블루 팀" : "레드 팀")}
      </span>
    </div>
  );
  const objectives = (
    <div className="tile obT">
      <span className="dots">
        {team.dragons.map((kind, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${i}-${kind}`}
            src={OBJECTIVE(DRAGON_ICON[kind] ?? "dragon_infernal")}
            alt=""
          />
        ))}
      </span>
      <span className="tw n">
        <TowerIcon />
        {team.towers}
      </span>
    </div>
  );
  const goldTile = (
    <div className="tile goT">
      <span
        className={`tg n ${lead ? "lead" : trail ? "trail" : ""}`}
        style={{ "--lc": color } as CSSProperties}
      >
        {formatGold(gold)}
      </span>
    </div>
  );
  // 바깥부터: 팀 이름 · 드래곤·포탑 · 골드 → 가운데 흰 판
  return side === "blue" ? (
    <>
      {name}
      {objectives}
      {goldTile}
    </>
  ) : (
    <>
      {goldTile}
      {objectives}
      {name}
    </>
  );
}

function TowerIcon() {
  return (
    <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden>
      <path
        d="M2 0h2v2h2V0h2v2h2V0h2v5l-2 2v7h2v2H0v-2h2V7L0 5V0h2z"
        fill="currentColor"
        opacity=".85"
      />
    </svg>
  );
}

function PlayerRow({
  player,
  version,
  elapsed,
}: {
  player: LiveGamePlayerView;
  version: string;
  elapsed: number;
}) {
  const look = useBroadcastLook();
  const name =
    playerDisplayName(player, look.settings.nameDisplay) ||
    player.gameName ||
    "";
  const respawn = Math.ceil(player.respawnTimer - elapsed);
  const dead = player.isDead && respawn > 0;
  const items = player.items.slice(0, 6);
  const trinket = player.items[6] ?? 0;
  return (
    <div className={`rw ${dead ? "dead" : ""}`}>
      <div className={`ch ${dead ? "dead" : ""}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={championIconUrl(player.champion, version)} alt="" />
        {dead ? (
          <span className="rs n">{respawn}</span>
        ) : (
          <span className="lv">{player.level}</span>
        )}
      </div>
      <div className="sp">
        {player.spells.map((spell) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={spell}
            src={`${DDRAGON}/${version}/img/spell/${spell}.png`}
            alt=""
          />
        ))}
      </div>
      <div className="who">
        <b>{name}</b>
        <span className="n">
          {player.kills}
          <i>/</i>
          {player.deaths}
          <i>/</i>
          {player.assists}
        </span>
      </div>
      <div className="cs n">{player.cs}</div>
      <div className="its">
        {items.map((id, i) =>
          id ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={`${i}-${id}`} src={itemIconUrl(id, version)} alt="" />
          ) : (
            <i key={`${i}-empty`} />
          ),
        )}
        {trinket ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="tr" src={itemIconUrl(trinket, version)} alt="" />
        ) : (
          <i className="tr" />
        )}
      </div>
    </div>
  );
}

function BuffStrip({
  buff,
  gameTime,
  teamName,
  color,
  top,
}: {
  buff: LiveGameBuffView;
  gameTime: number;
  teamName: string;
  color: string;
  top: number;
}) {
  const left = Math.max(0, buff.endsAt - gameTime);
  const total = BUFF_SEC[buff.kind];
  return (
    <div className="bf" style={{ top }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={OBJECTIVE(buff.kind === "baron" ? "baron" : "dragon_elder")}
        alt=""
      />
      <div className="tx">
        <b>{buff.kind === "baron" ? "내셔 남작" : "장로 드래곤"}</b>
        <span style={{ color }}>{teamName}</span>
      </div>
      <div className="tm n">{formatGameClock(left)}</div>
      <div
        className="pg"
        style={{
          width: `${Math.min(100, (left / total) * 100)}%`,
          background: color,
        }}
      />
    </div>
  );
}
