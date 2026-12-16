import type {
  RoomProgressSeries,
  RoomProgressSnapshot,
  RoomProgressTeam,
} from "./room-progress-panel";

/*
 * 지워진 방의 결과 스냅샷 (2026-12-17).
 *
 * 방이 지워지면 팀·대진(MatchSeries) 행이 같이 사라져서, 디스코드 공지는 내전을 끝까지 치른 방도
 * 「방이 해산되었습니다」 카드로 덮였다 — 방금까지 보이던 우승·대진 결과가 없어졌다.
 * 경기(Match)에는 방 번호·팀 이름·승자·대진 자리가 스냅샷으로 남아 있으니, 그것만으로
 * 종료 카드에 그릴 스냅샷을 다시 만든다. DB 를 모르는 순수 함수 — 조회는 DiscordBotService 가 한다.
 */

type Slot = "A" | "B";

/** 그 방에서 끝난 경기 한 판 */
export interface FinishedMatchRow {
  completedAt: Date;
  roomName: string | null;
  roomTeamMode: string | null;
  roomHostName: string | null;
  roomIsPrivate: boolean | null;
  /** 대진 자리 — 다전제의 세트들은 round·matchNumber 가 같다 */
  round: number | null;
  matchNumber: number | null;
  gameNumber: number;
  bracketRound: string | null;
  bracketType: string | null;
  /** 팀을 가리는 값(방이 지워져도 남는 팀 id 스냅샷) */
  teamAKey: string | null;
  teamBKey: string | null;
  teamAName: string | null;
  teamBName: string | null;
  winnerSlot: Slot | null;
  roster: { username: string; teamSlot: Slot }[];
}

/**
 * 마지막 내전의 경기만 고른다. 한 방에서 내전을 여러 번 치르면(끝나고 로비로 돌아가 팀을 새로 짬)
 * 앞선 내전의 경기도 같은 방 번호로 남는다. 마지막 경기의 두 팀에서 시작해, 팀이 이어지는
 * 경기(토너먼트는 대진을 타고 전부 이어진다)만 모은다.
 */
function lastSession(rows: FinishedMatchRow[]): FinishedMatchRow[] {
  const latest = rows.reduce((a, b) => (b.completedAt > a.completedAt ? b : a));
  const teams = new Set(
    [latest.teamAKey, latest.teamBKey].filter(Boolean) as string[],
  );
  // 팀을 가릴 값이 없는 옛 기록이면 고를 근거가 없다 — 전부 쓴다
  if (teams.size === 0) return rows;
  const picked = new Set<FinishedMatchRow>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of rows) {
      if (picked.has(row)) continue;
      const a = row.teamAKey;
      const b = row.teamBKey;
      if ((a && teams.has(a)) || (b && teams.has(b))) {
        picked.add(row);
        for (const key of [a, b]) {
          if (key && !teams.has(key)) {
            teams.add(key);
            grew = true;
          }
        }
      }
    }
  }
  return rows.filter((row) => picked.has(row));
}

/** 끝난 경기들로 종료 카드용 스냅샷을 만든다. 끝난 경기가 없으면 null */
export function buildFinishedRoomSnapshot(
  rows: FinishedMatchRow[],
): RoomProgressSnapshot | null {
  if (rows.length === 0) return null;
  const session = lastSession(rows);
  const latest = session.reduce((a, b) =>
    b.completedAt > a.completedAt ? b : a,
  );

  // 같은 대진 자리·같은 두 팀의 세트를 한 시리즈로 모은다
  const groups = new Map<string, FinishedMatchRow[]>();
  for (const row of session) {
    const pair = [row.teamAKey ?? "", row.teamBKey ?? ""].sort().join("|");
    const key = `${row.round ?? ""}:${row.matchNumber ?? ""}:${pair}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const series: RoomProgressSeries[] = [...groups.values()].map((games, i) => {
    const first = [...games].sort((a, b) => a.gameNumber - b.gameNumber)[0];
    const aKey = first.teamAKey;
    const bKey = first.teamBKey;
    // 세트마다 진영이 바뀌어 저장돼도 팀 기준으로 센다
    const winnerKey = (g: FinishedMatchRow) =>
      g.winnerSlot === "A"
        ? g.teamAKey
        : g.winnerSlot === "B"
          ? g.teamBKey
          : null;
    const winsA = games.filter((g) => aKey && winnerKey(g) === aKey).length;
    const winsB = games.filter((g) => bKey && winnerKey(g) === bKey).length;
    const top = Math.max(winsA, winsB);
    return {
      round: first.round ?? 1,
      matchNumber: first.matchNumber ?? i + 1,
      bracketRound: first.bracketRound,
      bracketType: first.bracketType,
      teamAId: aKey,
      teamAName: first.teamAName,
      teamBId: bKey,
      teamBName: first.teamBName,
      winsA,
      winsB,
      // 몇 판제였는지는 남지 않는다 — 이긴 쪽 승수로 되짚는다(2승이면 3판제)
      bestOf: Math.max(1, top * 2 - 1),
      status: "COMPLETED",
      winnerId: winsA === winsB ? null : winsA > winsB ? aKey : bKey,
    };
  });
  series.sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber);

  // 팀 명단 — 경기 명단 스냅샷에서 모은다(팀장은 남지 않아 따로 세우지 않는다)
  const teams = new Map<string, RoomProgressTeam>();
  for (const row of [...session].sort(
    (a, b) => a.completedAt.getTime() - b.completedAt.getTime(),
  )) {
    for (const slot of ["A", "B"] as const) {
      const id = slot === "A" ? row.teamAKey : row.teamBKey;
      if (!id) continue;
      const team = teams.get(id) ?? {
        id,
        name: (slot === "A" ? row.teamAName : row.teamBName) ?? `${slot}팀`,
        captainName: null,
        members: [],
      };
      for (const r of row.roster) {
        if (r.teamSlot === slot && !team.members.includes(r.username)) {
          team.members.push(r.username);
        }
      }
      teams.set(id, team);
    }
  }

  return {
    roomName: latest.roomName ?? "내전",
    hostName: latest.roomHostName ?? "",
    teamMode: latest.roomTeamMode ?? "",
    isPrivate: latest.roomIsPrivate === true,
    status: "COMPLETED",
    finishedAt: latest.completedAt,
    teams: [...teams.values()],
    series,
  };
}
