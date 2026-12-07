/**
 * 데스크톱 앱 짝 맺기·풀기 (docs/features/2026-12-07-nexus-desktop-design.md 3절).
 *
 * 앱 안에서 로그인된 상태면 이 PC 전용 열쇠를 받아 앱 본체에 넘긴다.
 * 어느 계정이 짝을 맺었는지는 이 PC 의 localStorage 에 적어 두고,
 * 계정이 바뀌면 이전 열쇠를 끊고 새로 맺는다.
 */
import { desktopApi } from "./api-client";
import {
  getDesktopBridge,
  type DesktopStatus,
  type NexusDesktopBridge,
} from "./desktop";

/** 이 PC 가 받은 기기 id — 로그아웃·계정 바꿈 때 서버에서 끊을 대상 */
export const DESKTOP_DEVICE_ID_KEY = "nexus.desktop.deviceId";
/** 짝을 맺은 계정 id */
export const DESKTOP_USER_ID_KEY = "nexus.desktop.userId";

const DEVICE_NAME = "Windows PC";

/**
 * 로그아웃이 시작되면 짝 맺기를 멈춘다. 로그아웃은 짝을 푼 뒤 페이지를 새로 불러오는데,
 * 그 사이 아직 로그인 상태가 남아 있어 「짝 풀림」을 보고 새 열쇠를 다시 받는 일이 있었다.
 * 새로고침되면 모듈이 새로 올라오므로 따로 되돌리지 않는다.
 */
let pairingSuspended = false;

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function clearStored() {
  try {
    localStorage.removeItem(DESKTOP_DEVICE_ID_KEY);
    localStorage.removeItem(DESKTOP_USER_ID_KEY);
  } catch {}
}

/**
 * 짝을 (다시) 맺어야 하는지 — 짝이 없거나 다른 계정이 맺어 둔 PC.
 * 누구와 짝인지는 본체가 서버에 확인한 값(pairedUserId)을 먼저 본다. 사이트 저장소는
 * 지워질 수 있어서(앱 데이터 삭제 등) 본체가 아직 확인 전일 때만 참고한다.
 */
export function needsPairing(
  status: Pick<DesktopStatus, "paired" | "pairedUserId">,
  userId: string,
): boolean {
  if (!status.paired) return true;
  const pairedUser = status.pairedUserId ?? readStored(DESKTOP_USER_ID_KEY);
  return pairedUser !== null && pairedUser !== userId;
}

/**
 * 이전 짝을 정리한다. 열쇠 폐기는 본체가 unpair 때 그 열쇠로 직접 한다(누가 로그인해 있든 됨).
 * 여기서 로그인 토큰으로 한 번 더 끊는 건 로그아웃처럼 주인 토큰이 살아 있을 때를 위한 보조다.
 * 서버 끊기는 실패해도 넘어가고, 앱 본체의 열쇠 지우기와 저장값 삭제는 반드시 한다.
 */
async function releasePairing(bridge: NexusDesktopBridge) {
  const oldDeviceId = readStored(DESKTOP_DEVICE_ID_KEY);
  if (oldDeviceId) {
    await desktopApi.revokeDevice(oldDeviceId).catch(() => {});
  }
  await bridge.unpair().catch(() => {});
  clearStored();
}

/**
 * 이 PC 가 지금 계정과 짝지어져 있게 한다. 필요 없으면 아무 일도 안 한다.
 * 판단은 화면 상태가 아니라 본체에 **지금** 물어본 값으로 한다 — 계정을 바꾸는 도중
 * 「짝 없음」 알림이 늦게 그려지면 화면 상태만 보고 열쇠를 두 번 받았다.
 */
export async function ensurePaired(bridge: NexusDesktopBridge, userId: string) {
  if (pairingSuspended) return;
  const status = await bridge.status();
  if (pairingSuspended || !needsPairing(status, userId)) return;

  if (status.paired) await releasePairing(bridge);
  const appVersion = await bridge.version().catch(() => "unknown");
  const issued = await desktopApi.issueDevice({
    name: DEVICE_NAME,
    appVersion,
  });
  await bridge.pair(issued.key);
  try {
    localStorage.setItem(DESKTOP_DEVICE_ID_KEY, issued.id);
    localStorage.setItem(DESKTOP_USER_ID_KEY, userId);
  } catch {}
}

/** 로그아웃 — 앱 안이면 이 PC 열쇠를 끊고 본체에서도 지운다(브라우저면 아무 일 없음) */
export async function releaseDesktopOnLogout() {
  const bridge = getDesktopBridge();
  if (!bridge) return;
  pairingSuspended = true;
  await releasePairing(bridge);
}
