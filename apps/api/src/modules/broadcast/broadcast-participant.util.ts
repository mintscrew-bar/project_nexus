/**
 * 방송 스냅샷의 방 참가자 한 명 — 대기실 화면이 사이트 로비와 같은 참가자 카드를 그릴 때 쓴다.
 *
 * 로비 카드가 보여 주는 것(주 라인 티어·주/부 라인 그림·방장 왕관·꾸미기)을 방송 화면도 똑같이
 * 그리려면 같은 재료가 필요하다. 방송 화면은 로그인 없이 토큰 주소 하나로 열리므로,
 * 로비처럼 방 상세·꾸미기 API 를 따로 부르지 않고 스냅샷에 실어 보낸다.
 * (서비스에서 떼어 둔 이유: 프리즈마 없이 단위 테스트로 값을 확인하려고)
 */

/** 참가자가 장착한 꾸미기 — ShopService.getLoadouts 가 돌려주는 한 사람 몫 */
export type BroadcastParticipantCosmetics = {
  CARD_FRAME?: string;
  AVATAR_FRAME?: string;
  NAME_STYLE?: string;
  nameTint?: unknown;
} | null;

/** 주 라인 티어 — 방장이 조정한 값이면 adjustedByHost 가 켜진다 */
export type BroadcastMainRoleTier = {
  tier: string;
  rank: string | null;
  adjustedByHost: boolean;
} | null;

/**
 * 프리즈마로 읽은 참가자 한 줄을 스냅샷 모양으로 바꾼다.
 *
 * @param p 참가자 줄 — user.riotAccounts 는 대표 계정이 맨 앞에 오게 정렬돼 있어야 한다
 *          (HostTierAdjustmentService.applyToRoom 을 먼저 거치면 roleTiers 에 방장 조정이 입혀져 있다)
 * @param hostId 방장 — 카드에 왕관을 그린다
 * @param cosmetics 이 사람이 장착한 꾸미기. 대기실 장면이 아니면 읽지 않으므로 null
 */
export function toBroadcastParticipant(
  p: any,
  hostId: string | null | undefined,
  cosmetics: BroadcastParticipantCosmetics = null,
) {
  const riot = p.user?.riotAccounts?.[0] ?? null;
  const mainRole: string | null = riot?.mainRole ?? null;
  // 주 라인 티어 — 사이트 로비 카드와 같은 값(방장이 조정했으면 조정한 값).
  // 주 라인을 정하지 않았거나 그 라인 티어가 없으면 null 이고, 화면은 솔로랭크 티어를 쓴다.
  const roleTier = mainRole
    ? ((Array.isArray(riot?.roleTiers) ? riot.roleTiers : []).find(
        (entry: { role: string }) => entry.role === mainRole,
      ) ?? null)
    : null;
  const mainRoleTier: BroadcastMainRoleTier = roleTier?.tier
    ? {
        tier: roleTier.tier,
        rank: roleTier.rank || null,
        adjustedByHost: roleTier.adjustedByHost === true,
      }
    : null;

  return {
    userId: p.userId,
    username: p.user?.username ?? null,
    gameName: riot?.gameName ?? null,
    avatar: p.user?.avatar ?? null,
    isReady: p.isReady,
    isCaptain: p.isCaptain,
    isHost: !!hostId && p.userId === hostId,
    // 미연동/언랭이면 null — 오버레이에서 티어 배지를 숨긴다.
    tier: riot?.tier ?? null,
    rank: riot?.rank || null,
    lp: typeof riot?.lp === "number" ? riot.lp : null,
    mainRole,
    subRole: (riot?.subRole ?? null) as string | null,
    mainRoleTier,
    cosmetics,
  };
}
