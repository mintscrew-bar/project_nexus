/**
 * 홈 배너의 「이미 함께하는 스트리머」 줄을 고르는 규칙.
 * (서비스에서 떼어 둔 이유: 프리즈마 없이 단위 테스트로 순서를 확인하려고)
 *
 * - 최근에 내전을 한 판도 열지 않은 관리자 계정은 뺀다(운영자 결정 2026-12-28).
 *   관리자 권한이 있어도 실제로 내전 방송을 하는 스트리머는 세운다 — 처음에는 관리자 권한이면
 *   모두 뺐는데, 관리자 권한을 가진 스트리머까지 줄에서 사라졌다. 빼려던 것은 방송 채널만
 *   연결해 둔 운영용 계정이다.
 * - 순서는 「자주 쓰는 순」: 최근에 연 내전 경기 수가 많은 사람이 앞.
 *   같으면 팔로워가 많은 사람, 그래도 같으면 먼저 인증한 사람.
 */

/** 인증된 방송 채널 한 줄 — 한 사람이 여러 채널을 가질 수 있다 */
export type BannerStreamerChannel = {
  userId: string;
  username: string;
  avatar: string | null;
  role: string;
  channelName: string | null;
  channelImageUrl: string | null;
  followerCount: number | null;
  verifiedAt: Date | null;
};

/** 배너에 내보내는 스트리머 한 명 */
export type BannerStreamer = {
  userId: string;
  name: string;
  avatar: string | null;
};

/** 배너에 얼굴을 세우는 최대 인원 — 넓은 배너에서 한 줄에 들어가는 수 */
export const BANNER_STREAMER_MAX = 6;

/**
 * 채널 목록을 사람 단위로 묶어 배너에 세울 순서로 돌려준다.
 *
 * @param channels 인증된 활성 채널(운영용 관리자 계정 포함 — 여기서 걸러 낸다)
 * @param hostedByUser 사람별 최근에 연 내전 경기 수
 * @returns streamers — 앞에서부터 최대 BANNER_STREAMER_MAX 명, total — 운영용 계정을 뺀 전체 인원
 */
export function pickBannerStreamers(
  channels: BannerStreamerChannel[],
  hostedByUser: Map<string, number>,
): { streamers: BannerStreamer[]; total: number } {
  // 사람 단위로 묶는다 — 채널이 여럿이면 팔로워가 많은 채널을 대표로
  const byUser = new Map<string, BannerStreamerChannel>();
  for (const channel of channels) {
    // 운영용 계정 — 관리자 권한이면서 최근에 연 내전이 없다
    if (channel.role === "ADMIN" && !hostedByUser.get(channel.userId)) continue;
    const kept = byUser.get(channel.userId);
    if (!kept || (channel.followerCount ?? 0) > (kept.followerCount ?? 0)) {
      byUser.set(channel.userId, channel);
    }
  }
  const people = [...byUser.values()].sort((a, b) => {
    const hostedDiff =
      (hostedByUser.get(b.userId) ?? 0) - (hostedByUser.get(a.userId) ?? 0);
    if (hostedDiff !== 0) return hostedDiff;
    const followerDiff = (b.followerCount ?? 0) - (a.followerCount ?? 0);
    if (followerDiff !== 0) return followerDiff;
    return (a.verifiedAt?.getTime() ?? 0) - (b.verifiedAt?.getTime() ?? 0);
  });
  return {
    total: people.length,
    streamers: people.slice(0, BANNER_STREAMER_MAX).map((person) => ({
      userId: person.userId,
      // 방송에서 쓰는 이름이 사이트 닉네임보다 알아보기 쉽다
      name: person.channelName?.trim() || person.username,
      // 사이트 프로필 사진이 없으면 방송 채널 사진
      avatar: person.avatar || person.channelImageUrl || null,
    })),
  };
}
