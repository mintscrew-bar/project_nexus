import { buildRoomProgressPanel } from "./room-progress-panel";
import {
  buildFinishedRoomSnapshot,
  type FinishedMatchRow,
} from "./room-finished-snapshot";

/** V2 컨테이너에서 텍스트 조각만 순서대로 뽑는다 */
const textOf = (payload: ReturnType<typeof buildRoomProgressPanel>) => {
  const out: string[] = [];
  const walk = (component: any) => {
    if (component.type === 10) out.push(component.content);
    for (const child of component.components ?? []) walk(child);
    if (component.accessory) walk(component.accessory);
  };
  walk(payload.components[0].toJSON());
  return out.join("\n");
};

/** 끝난 경기 한 판 — 하늘 팀(ta) 대 바다 팀(tb), 하늘 팀 승 */
const game = (over: Partial<FinishedMatchRow> = {}): FinishedMatchRow => ({
  completedAt: new Date("2026-12-12T12:00:00Z"),
  roomName: "금요일 내전",
  roomTeamMode: "AUCTION",
  roomHostName: "방장",
  roomIsPrivate: false,
  round: 1,
  matchNumber: 1,
  gameNumber: 1,
  bracketRound: null,
  bracketType: null,
  teamAKey: "ta",
  teamBKey: "tb",
  teamAName: "하늘 팀",
  teamBName: "바다 팀",
  winnerSlot: "A",
  roster: [
    { username: "하나", teamSlot: "A" },
    { username: "두리", teamSlot: "A" },
    { username: "세찌", teamSlot: "B" },
    { username: "네찌", teamSlot: "B" },
  ],
  ...over,
});

describe("buildFinishedRoomSnapshot — 지워진 방의 결과를 남은 경기 기록으로 되살린다", () => {
  it("끝난 경기가 없으면 되살릴 결과가 없다", () => {
    expect(buildFinishedRoomSnapshot([])).toBeNull();
  });

  it("단판 내전 — 방 정보와 대진 한 줄, 두 팀 명단", () => {
    const snap = buildFinishedRoomSnapshot([game()])!;
    expect(snap).toMatchObject({
      roomName: "금요일 내전",
      hostName: "방장",
      teamMode: "AUCTION",
      isPrivate: false,
      status: "COMPLETED",
      finishedAt: new Date("2026-12-12T12:00:00Z"),
    });
    expect(snap.series).toEqual([
      expect.objectContaining({
        round: 1,
        matchNumber: 1,
        teamAId: "ta",
        teamAName: "하늘 팀",
        teamBId: "tb",
        teamBName: "바다 팀",
        winsA: 1,
        winsB: 0,
        bestOf: 1,
        winnerId: "ta",
        status: "COMPLETED",
      }),
    ]);
    expect(snap.teams).toEqual([
      {
        id: "ta",
        name: "하늘 팀",
        captainName: null,
        members: ["하나", "두리"],
      },
      {
        id: "tb",
        name: "바다 팀",
        captainName: null,
        members: ["세찌", "네찌"],
      },
    ]);
  });

  it("다전제 — 같은 대진의 세트를 모아 스코어로 센다", () => {
    const snap = buildFinishedRoomSnapshot([
      game({ gameNumber: 1, winnerSlot: "A" }),
      game({ gameNumber: 2, winnerSlot: "B" }),
      game({
        gameNumber: 3,
        winnerSlot: "A",
        completedAt: new Date("2026-12-12T14:00:00Z"),
      }),
    ])!;
    expect(snap.series).toHaveLength(1);
    expect(snap.series[0]).toMatchObject({
      winsA: 2,
      winsB: 1,
      bestOf: 3,
      winnerId: "ta",
    });
    expect(snap.finishedAt).toEqual(new Date("2026-12-12T14:00:00Z"));
  });

  it("승패가 안 남은 판은 스코어에 넣지 않는다", () => {
    const snap = buildFinishedRoomSnapshot([game({ winnerSlot: null })])!;
    expect(snap.series[0]).toMatchObject({
      winsA: 0,
      winsB: 0,
      winnerId: null,
    });
  });

  it("토너먼트 — 대진마다 한 줄, 결승 승자가 우승으로 그려진다", () => {
    const snap = buildFinishedRoomSnapshot([
      game({ bracketRound: "SF", matchNumber: 1 }),
      game({
        bracketRound: "SF",
        matchNumber: 2,
        teamAKey: "tc",
        teamBKey: "td",
        teamAName: "숲 팀",
        teamBName: "불 팀",
        winnerSlot: "B",
        roster: [
          { username: "다섯", teamSlot: "A" },
          { username: "여섯", teamSlot: "B" },
        ],
      }),
      game({
        bracketRound: "GF",
        round: 2,
        matchNumber: 1,
        teamAKey: "ta",
        teamBKey: "td",
        teamBName: "불 팀",
        winnerSlot: "B",
        completedAt: new Date("2026-12-12T15:00:00Z"),
        roster: [
          { username: "하나", teamSlot: "A" },
          { username: "여섯", teamSlot: "B" },
        ],
      }),
    ])!;
    expect(snap.series.map((s) => s.bracketRound)).toEqual(["SF", "SF", "GF"]);
    const text = textOf(
      buildRoomProgressPanel(snap, { lobbyUrl: null, resultUrl: null }),
    );
    expect(text).toContain("내전 종료");
    expect(text).toContain("우승 불 팀");
    expect(text).toContain("**하늘 팀** 1 : 0 바다 팀");
  });

  it("같은 방에서 앞서 다른 팀으로 치른 내전은 섞지 않는다 — 마지막 내전만", () => {
    const snap = buildFinishedRoomSnapshot([
      // 앞선 내전: 전혀 다른 두 팀, 같은 대진 자리(1라운드 1경기)
      game({
        completedAt: new Date("2026-12-12T09:00:00Z"),
        teamAKey: "old-a",
        teamBKey: "old-b",
        teamAName: "옛 팀",
        teamBName: "지난 팀",
      }),
      game({ completedAt: new Date("2026-12-12T12:00:00Z") }),
    ])!;
    expect(snap.series).toHaveLength(1);
    expect(snap.series[0].teamAName).toBe("하늘 팀");
    expect(snap.teams.map((t) => t.name)).toEqual(["하늘 팀", "바다 팀"]);
  });
});
