import "reflect-metadata";
import { ArgumentMetadata, ValidationPipe } from "@nestjs/common";
import { GLOBAL_VALIDATION_PIPE_OPTIONS } from "../../../common/validation-pipe.options";
import { LiveDraftDto } from "./draft.dto";

/** 앱(nexus-lcu LiveDraftState)이 실제로 보내는 모양 — 빈 밴 칸·가려진 이름은 null */
const player = (cellId: number, over: Record<string, unknown> = {}) => ({
  cellId,
  puuid: `puuid-${cellId}`,
  gameName: `선수${cellId}`,
  tagLine: "KR1",
  position: null,
  championId: null,
  intentId: 157,
  isActing: false,
  ...over,
});
const body = () => ({
  phase: "BAN_PICK",
  timeLeftMs: 27_500,
  sentAt: 1_796_987_482_000,
  actingSide: "red",
  actingType: "pick",
  blue: {
    bans: [266, null, null, null, null],
    players: [0, 1, 2, 3, 4].map((c) => player(c)),
  },
  red: {
    bans: [null, null, null, null, null],
    players: [5, 6, 7, 8, 9].map((c) =>
      player(c, c === 7 ? { isActing: true, championId: 103 } : {}),
    ),
  },
});

describe("LiveDraftDto (운영과 같은 전역 파이프)", () => {
  const pipe = new ValidationPipe(GLOBAL_VALIDATION_PIPE_OPTIONS);
  const meta: ArgumentMetadata = { type: "body", metatype: LiveDraftDto };

  it("앱이 보내는 밴픽 상태를 그대로 받는다(빈 밴 칸 null 유지)", async () => {
    const input = body();
    const out = (await pipe.transform(input, meta)) as LiveDraftDto;
    expect(out.blue.bans).toEqual([266, null, null, null, null]);
    expect(out.red.players[2].isActing).toBe(true);
    expect(out.red.players[2].championId).toBe(103);
    expect(out.blue.players[0].position).toBeNull();
    expect(out.actingSide).toBe("red");
  });

  it("관전석·랭크처럼 진행 중인 차례·이름이 없어도 받는다", async () => {
    const input = {
      ...body(),
      actingSide: null,
      actingType: null,
      blue: {
        bans: [null, null, null, null, null],
        players: [player(0, { puuid: null, gameName: null, tagLine: null })],
      },
    };
    await expect(pipe.transform(input, meta)).resolves.toBeDefined();
  });

  it("밴 칸이 5개를 넘거나 숫자가 아니면 막는다", async () => {
    const tooMany = body();
    tooMany.blue.bans = [1, 2, 3, 4, 5, 6];
    await expect(pipe.transform(tooMany, meta)).rejects.toBeDefined();
    const notNumber = body() as any;
    notNumber.blue.bans = ["266", null, null, null, null];
    await expect(pipe.transform(notNumber, meta)).rejects.toBeDefined();
  });

  it("한 진영 선수가 5명을 넘거나 모르는 단계면 막는다", async () => {
    const crowd = body();
    crowd.red.players = [5, 6, 7, 8, 9, 10].map((c) => player(c));
    await expect(pipe.transform(crowd, meta)).rejects.toBeDefined();
    await expect(
      pipe.transform({ ...body(), phase: "LOBBY" }, meta),
    ).rejects.toBeDefined();
  });

  it('isActing 에 문자열 "false" 가 와도 true 로 바뀌지 않는다', async () => {
    const tricky = body() as any;
    tricky.blue.players[0].isActing = "false";
    await expect(pipe.transform(tricky, meta)).rejects.toBeDefined();
  });
});
