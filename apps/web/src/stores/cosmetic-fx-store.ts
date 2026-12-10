import { create } from "zustand";

/**
 * 꾸미기 효과 보기 설정 (설정 > 화면 설정, Task 22).
 *
 * - full  : 움직임 그대로
 * - still : 멈춘 그림 — 장식은 보이되 움직이지 않는다(날아다니는 것은 숨김)
 * - off   : 숨기기 — 남의 장식까지 전부 안 보이고 기본 모습으로 본다
 *
 * 이 브라우저에만 저장한다(계정 설정 아님). 실제 적용은 <html> 의
 * `cfx-still`·`cfx-off` 클래스로 하고, 규칙은 globals.css 「꾸미기 효과 설정」.
 */
export type CosmeticFxMode = "full" | "still" | "off";

const KEY = "nexus:cosmetic-fx";
const MODES: CosmeticFxMode[] = ["full", "still", "off"];

function read(): CosmeticFxMode {
  try {
    const raw = window.localStorage.getItem(KEY);
    return MODES.includes(raw as CosmeticFxMode)
      ? (raw as CosmeticFxMode)
      : "full";
  } catch {
    return "full";
  }
}

/** <html> 클래스를 모드에 맞춘다 — 캔버스 장식(픽셀 불)도 이 클래스를 보고 멈춘다 */
function apply(mode: CosmeticFxMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("cfx-still", mode === "still");
  root.classList.toggle("cfx-off", mode === "off");
}

/**
 * 게임 중 잠깐 멈춤(앱, 2026-12-10) — 롤 게임이 돌아가는 동안(또는 앱 창이 안 보일 때) 「움직임 그대로」를
 * 「멈춘 그림」으로 낮춘다. 저장하지 않고, 게임이 끝나면 고른 설정으로 돌아온다.
 * 앱 창은 게임 뒤에서도 「보이는 창」이라 영상·장식 애니메이션이 계속 그려져 게임과 GPU 를 나눠 썼다.
 */
const effective = (
  saved: CosmeticFxMode,
  gamePaused: boolean,
): CosmeticFxMode => (gamePaused && saved === "full" ? "still" : saved);

interface CosmeticFxState {
  /** 지금 실제로 적용되는 모드(게임 중 멈춤 반영) — 장식·영상은 이걸 본다 */
  mode: CosmeticFxMode;
  /** 사용자가 고른 모드(저장값) — 설정 화면은 이걸 보여 준다 */
  saved: CosmeticFxMode;
  /** 게임 중이라 잠깐 멈춘 상태인가 — 캐러셀 자동 넘김도 이걸 보고 멈춘다 */
  gamePaused: boolean;
  hydrated: boolean;
  hydrate: () => void;
  setMode: (mode: CosmeticFxMode) => void;
  setGamePaused: (paused: boolean) => void;
}

export const useCosmeticFxStore = create<CosmeticFxState>((set, get) => ({
  mode: "full",
  saved: "full",
  gamePaused: false,
  hydrated: false,

  hydrate: () => {
    if (get().hydrated) return;
    const saved = read();
    const mode = effective(saved, get().gamePaused);
    apply(mode);
    set({ saved, mode, hydrated: true });
  },

  setMode: (saved) => {
    try {
      window.localStorage.setItem(KEY, saved);
    } catch {
      // 저장이 막힌 환경에서는 지금 탭에서만 적용된다
    }
    const mode = effective(saved, get().gamePaused);
    apply(mode);
    set({ saved, mode });
  },

  setGamePaused: (gamePaused) => {
    if (get().gamePaused === gamePaused) return;
    const mode = effective(get().saved, gamePaused);
    apply(mode);
    set({ gamePaused, mode });
  },
}));

/** 캔버스로 그리는 장식이 매 박자 확인한다 — 「멈춘 그림」·「숨기기」면 그리지 않는다 */
export function cosmeticFxPaused(): boolean {
  if (typeof document === "undefined") return false;
  const cl = document.documentElement.classList;
  return cl.contains("cfx-still") || cl.contains("cfx-off");
}
