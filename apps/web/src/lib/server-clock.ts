/**
 * 서버가 보낸 마감 시각을 이 PC 의 시계 기준으로 옮긴다.
 *
 * 서버는 마감을 "서버 시계의 절대 시각"(timerEnd)으로 보낸다. 화면이 그것을 그대로
 * `Date.now()` 와 비교하면 PC 시계가 틀린 만큼 남은 시간이 어긋난다 — 시계가 10초
 * 느린 PC 에서는 10초 남은 것으로 보이는데 서버는 이미 마감 처리(자동 픽)를 한다.
 *
 * 서버가 같이 보낸 "지금"(serverNow)과의 차이만 쓰면 PC 시계가 얼마나 틀렸든 남은
 * 시간이 맞는다. 오차는 그 메시지가 오는 데 걸린 시간(수십 ms)뿐이다.
 *
 * serverNow 가 없으면(옛 서버·옛 메시지) 받은 값을 그대로 돌려준다.
 */
export function toLocalDeadline(
  deadline: number,
  serverNow?: number | null,
  localNow: number = Date.now(),
): number {
  if (typeof serverNow !== "number" || !Number.isFinite(serverNow)) {
    return deadline;
  }
  return localNow + Math.max(0, deadline - serverNow);
}
