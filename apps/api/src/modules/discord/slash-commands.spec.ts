import { buildSlashCommands } from "./slash-commands";

/**
 * 봇이 디스코드에 등록하는 명령 모양.
 *
 * 배그는 2026-12 에 넥서스에서 빠졌다. 등록 명령에 선택지가 남아 있으면 디스코드
 * 화면에서 계속 고를 수 있으므로, 명령 전체를 글자로 펴서 흔적이 없는지 본다.
 */
describe("buildSlashCommands", () => {
  /** 검사에 필요한 만큼만 본 명령 옵션 모양 */
  type Option = {
    name: string;
    options?: Option[];
    choices?: { value: unknown }[];
  };
  const commands = buildSlashCommands() as unknown as Option[];
  const nexus = commands.find((command) => command.name === "nexus");
  const sub = (name: string) =>
    (nexus?.options ?? []).find((option) => option.name === name);

  it("등록 명령에 배그 흔적이 없다", () => {
    expect(JSON.stringify(commands)).not.toMatch(
      /PUBG|배그|배틀그라운드|pubgmode/,
    );
  });

  it("예약 개설은 시각·팀 구성·정원을 받고, 정원은 롤 정원표 그대로다", () => {
    const options = sub("schedule")?.options ?? [];
    const names = options.map((option) => option.name);
    expect(names).toEqual(expect.arrayContaining(["time", "mode", "size"]));
    expect(names).not.toContain("platform");
    const sizes = options
      .find((option) => option.name === "size")
      ?.choices?.map((choice) => choice.value);
    expect(sizes).toEqual([10, 15, 20, 30, 40]);
  });

  it("기록·랭킹·예약 명령은 그대로 있다", () => {
    for (const name of ["stats", "leaderboard", "schedule", "rooms"]) {
      expect(sub(name)).toBeDefined();
    }
  });
});
