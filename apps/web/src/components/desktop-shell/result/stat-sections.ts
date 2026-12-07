/**
 * 롤 결과창 「통계」 탭 구역·항목 — 결과창 stats 키(대문자)와 한글 이름.
 * 키는 실제 결과창 덤프로 확인했다(eog-stats-block, 선수당 숫자 기록 79개).
 * 공식(Riot) 기록은 같은 키 이름으로 채운다(api broadcast.service riotResult).
 * 아무 선수도 값이 없는 줄은 숨긴다 — 공식 기록엔 물리·마법 나눔이 없고, 결과창엔 사용 골드가 없다.
 */
export type StatFormat = "number" | "time";

export interface StatRow {
  label: string;
  /** 결과창 stats 키. "KDA" 는 처치/사망/도움으로 만든다 */
  key: string;
  format?: StatFormat;
}

export const STAT_SECTIONS: { title: string; rows: StatRow[] }[] = [
  {
    title: "전투",
    rows: [
      { label: "KDA", key: "KDA" },
      { label: "최대 연속 킬", key: "LARGEST_KILLING_SPREE" },
      { label: "최대 다중 킬", key: "LARGEST_MULTI_KILL" },
      { label: "군중 제어", key: "TIME_CCING_OTHERS" },
    ],
  },
  {
    title: "적에게 가한 피해량",
    rows: [
      {
        label: "챔피언에게 가한 피해량",
        key: "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS",
      },
      {
        label: "챔피언에게 가한 물리 피해량",
        key: "PHYSICAL_DAMAGE_DEALT_TO_CHAMPIONS",
      },
      {
        label: "챔피언에게 가한 마법 피해량",
        key: "MAGIC_DAMAGE_DEALT_TO_CHAMPIONS",
      },
      {
        label: "챔피언에게 가한 고정 피해량",
        key: "TRUE_DAMAGE_DEALT_TO_CHAMPIONS",
      },
      { label: "적에게 가한 피해량", key: "TOTAL_DAMAGE_DEALT" },
      { label: "적에게 가한 물리 피해량", key: "PHYSICAL_DAMAGE_DEALT_PLAYER" },
      { label: "적에게 가한 마법 피해량", key: "MAGIC_DAMAGE_DEALT_PLAYER" },
      { label: "적에게 가한 고정 피해량", key: "TRUE_DAMAGE_DEALT_PLAYER" },
      { label: "가장 강력한 치명타", key: "LARGEST_CRITICAL_STRIKE" },
      {
        label: "목표물에게 가한 피해량",
        key: "TOTAL_DAMAGE_DEALT_TO_OBJECTIVES",
      },
      { label: "포탑에게 가한 피해량", key: "TOTAL_DAMAGE_DEALT_TO_TURRETS" },
    ],
  },
  {
    title: "받은 피해량 및 치유된 피해량",
    rows: [
      { label: "회복량", key: "TOTAL_HEAL" },
      { label: "아군 회복량", key: "TOTAL_HEAL_ON_TEAMMATES" },
      {
        label: "아군에게 씌운 보호막",
        key: "TOTAL_DAMAGE_SHIELDED_ON_TEAMMATES",
      },
      { label: "받은 피해량", key: "TOTAL_DAMAGE_TAKEN" },
      { label: "받은 물리 피해량", key: "PHYSICAL_DAMAGE_TAKEN" },
      { label: "받은 마법 피해량", key: "MAGIC_DAMAGE_TAKEN" },
      { label: "받은 고정 피해량", key: "TRUE_DAMAGE_TAKEN" },
      { label: "감소시킨 피해량", key: "TOTAL_DAMAGE_SELF_MITIGATED" },
    ],
  },
  {
    title: "시야",
    rows: [
      { label: "시야 점수", key: "VISION_SCORE" },
      { label: "설치한 와드", key: "WARD_PLACED" },
      { label: "파괴한 와드", key: "WARD_KILLED" },
      { label: "구매한 제어 와드", key: "VISION_WARDS_BOUGHT_IN_GAME" },
      { label: "설치한 제어 와드", key: "DETECTOR_WARDS_PLACED" },
    ],
  },
  {
    title: "수입",
    rows: [
      { label: "획득한 골드", key: "GOLD_EARNED" },
      { label: "사용한 골드", key: "GOLD_SPENT" },
      { label: "처치한 미니언", key: "MINIONS_KILLED" },
      { label: "처치한 중립 몬스터", key: "NEUTRAL_MINIONS_KILLED" },
      { label: "아군 정글 몬스터", key: "NEUTRAL_MINIONS_KILLED_YOUR_JUNGLE" },
      { label: "적 정글 몬스터", key: "NEUTRAL_MINIONS_KILLED_ENEMY_JUNGLE" },
    ],
  },
  {
    title: "기타",
    rows: [
      { label: "챔피언 레벨", key: "LEVEL" },
      { label: "파괴한 포탑", key: "TURRETS_KILLED" },
      { label: "파괴한 억제기", key: "BARRACKS_KILLED" },
      { label: "사망 시간", key: "TOTAL_TIME_SPENT_DEAD", format: "time" },
    ],
  },
];

/** 한 선수의 한 항목 값(없으면 null) */
export function statValue(player: any, key: string): string | null {
  if (key === "KDA") {
    return typeof player?.kills === "number"
      ? `${player.kills}/${player.deaths}/${player.assists}`
      : null;
  }
  const v = player?.stats?.[key];
  return typeof v === "number" ? (v as number).toString() : null;
}

/** 표시 — 천 단위 쉼표, 시간은 분:초 */
export function formatStat(raw: string, format: StatFormat = "number"): string {
  if (raw.includes("/")) return raw;
  const n = Number(raw);
  if (format === "time")
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  return n.toLocaleString("ko-KR");
}
