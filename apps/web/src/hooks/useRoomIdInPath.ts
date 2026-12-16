"use client";

import { usePathname } from "next/navigation";

/** 방 안 화면의 주소에서 방 번호를 뽑는다 — 로비·대진표, 경매·드래프트·역할 선택 */
const ROOM_IN_PATH =
  /^\/[^/]+\/(?:tournaments\/([^/]+)\/(?:lobby|bracket)|(?:auction|draft|role-selection)\/([^/]+))/;

export function roomIdFromPath(pathname: string | null | undefined) {
  const m = ROOM_IN_PATH.exec(pathname ?? "");
  return m ? (m[1] ?? m[2] ?? null) : null;
}

/**
 * 지금 보고 있는 화면이 어느 방 안인지(아니면 null).
 * 프로필 카드·매물 카드가 「그 방에서만 쓰는 값」(방장의 티어 조정)을 받아 올 때 쓴다 —
 * 화면마다 방 번호를 내려 주지 않아도 되게 주소에서 읽는다.
 */
export function useRoomIdInPath(): string | null {
  return roomIdFromPath(usePathname());
}
