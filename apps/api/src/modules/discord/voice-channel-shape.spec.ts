import { teamSizeForRoom } from "@nexus/types";
import {
  TEAM_VOICE_EXTRA_SLOTS,
  teamVoiceChannelLimit,
} from "./voice-channel-limit";

/**
 * 디스코드 음성채널 정원.
 *
 * 여기서 검증하는 건 방 형태 → 팀 채널 정원 계산이다.
 * 대기실은 제한 없음(0)이라 여기서 다루지 않는다
 * (discord-voice.service.spec 의 createRoomChannels 테스트 참고).
 */
describe("음성채널 정원", () => {
  /** 팀 채널 정원은 선수 수 + 관전자·운영자 인터뷰용 여유 자리 */
  const teamChannelLimit = (teamSize: number) =>
    teamVoiceChannelLimit(teamSize);

  it("롤은 5인 + 여유 자리", () => {
    expect(
      teamChannelLimit(
        teamSizeForRoom({ gameTitle: "LOL", maxParticipants: 40 }),
      ),
    ).toBe(5 + TEAM_VOICE_EXTRA_SLOTS);
  });

  it("관전자·운영자가 인터뷰할 수 있게 팀 채널에 2자리 여유를 둔다", () => {
    expect(TEAM_VOICE_EXTRA_SLOTS).toBe(2);
    expect(teamChannelLimit(5)).toBe(7);
  });

  it("한 팀이 채널 둘로 갈리면 큰 쪽 인원 + 여유 자리", () => {
    // 7명 → 4+3 → 4 + 2
    expect(teamVoiceChannelLimit(7, 2)).toBe(6);
  });

  it("정원이 0이어도 채널 정원은 0(제한 없음)이 아니다", () => {
    // userLimit 0 은 "제한 없음"이라 팀 채널에 쓰면 아무나 들어온다.
    expect(teamChannelLimit(0)).toBe(1 + TEAM_VOICE_EXTRA_SLOTS);
  });

  it("디스코드 상한 99를 넘지 않는다", () => {
    expect(teamChannelLimit(200)).toBe(99);
  });
});
