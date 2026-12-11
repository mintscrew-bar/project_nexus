import "reflect-metadata";
import { ArgumentMetadata, ValidationPipe } from "@nestjs/common";
import { GLOBAL_VALIDATION_PIPE_OPTIONS } from "../../../common/validation-pipe.options";
import { LiveGameDto } from "./live.dto";

/** 앱(nexus-lcu LiveGameState)이 실제로 보내는 모양 */
const player = (over: Record<string, unknown> = {}) => ({
  gameName: "하루",
  tagLine: "KR1",
  champion: "MonkeyKing",
  position: null,
  level: 11,
  kills: 3,
  deaths: 1,
  assists: 4,
  cs: 186,
  items: [3071, 3047, 0, 0, 0, 0, 3340],
  spells: ["SummonerFlash", "SummonerTeleport"],
  isDead: false,
  respawnTimer: 0,
  ...over,
});
const team = () => ({
  kills: 15,
  towers: 1,
  dragons: ["Fire"],
  barons: 1,
  heralds: 0,
  players: [player(), player({ isDead: true, respawnTimer: 12.4 })],
});
const body = () => ({
  gameTime: 1297.5,
  spectating: true,
  sentAt: 1_796_987_482_000,
  blue: team(),
  red: team(),
  buffs: [{ kind: "baron", side: "blue", startedAt: 1250, endsAt: 1430 }],
});

describe("LiveGameDto (운영과 같은 전역 파이프)", () => {
  const pipe = new ValidationPipe(GLOBAL_VALIDATION_PIPE_OPTIONS);
  const meta: ArgumentMetadata = { type: "body", metatype: LiveGameDto };

  it("앱이 보내는 경기 상태를 그대로 받는다(소수 시각·빈 아이템 칸 포함)", async () => {
    const out = (await pipe.transform(body(), meta)) as LiveGameDto;
    expect(out.gameTime).toBe(1297.5);
    expect(out.blue.players[0].items).toEqual([3071, 3047, 0, 0, 0, 0, 3340]);
    expect(out.blue.players[1].respawnTimer).toBe(12.4);
    expect(out.buffs[0].side).toBe("blue");
  });

  it("이미지 주소에 들어가는 이름은 영문·숫자만 받는다", async () => {
    const bad = body();
    bad.blue.players[0].champion = "../../evil";
    await expect(pipe.transform(bad, meta)).rejects.toBeDefined();
    const badSpell = body();
    badSpell.red.players[0].spells = ["<script>"];
    await expect(pipe.transform(badSpell, meta)).rejects.toBeDefined();
  });

  it("모르는 드래곤 종류·한 팀 6명은 막는다", async () => {
    const dragon = body();
    dragon.blue.dragons = ["Shadow"];
    await expect(pipe.transform(dragon, meta)).rejects.toBeDefined();
    const crowd = body();
    crowd.red.players = [1, 2, 3, 4, 5, 6].map(() => player());
    await expect(pipe.transform(crowd, meta)).rejects.toBeDefined();
  });

  it('isDead 에 문자열 "false" 가 와도 true 로 바뀌지 않는다', async () => {
    const tricky = body() as any;
    tricky.blue.players[0].isDead = "false";
    await expect(pipe.transform(tricky, meta)).rejects.toBeDefined();
  });
});
