"use client";

import { useCallback, useEffect, useState } from "react";
import { lcuStatusLabel } from "@/components/desktop-shell/lcu-status-label";
import {
  useDesktopBridge,
  describeBridgeError,
} from "@/hooks/useDesktopBridge";

type Row = { label: string; ok: boolean; value: string };

/**
 * 설정 「서비스 정보」 — 앱 진단(앱 안에서만). 사이트가 앱 본체에 명령을 보내 결과·실패 이유를 그대로 보여 준다.
 * 실제 PC 에서만 생기는 문제(제목 표시줄 「롤 대기 중」인데 트레이는 「롤: 연결됨」, 테두리 두 겹 등)를
 * 원격으로 볼 수 없어 만든 칸 — 「복사」로 붙여 보내면 원인을 바로 안다.
 */
export function DesktopDiagnostics() {
  const { bridge } = useDesktopBridge();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [copied, setCopied] = useState(false);

  const run = useCallback(async () => {
    if (!bridge) return;
    const probe = async (
      label: string,
      call: (() => Promise<unknown>) | undefined,
      show: (value: any) => string,
    ): Promise<Row> => {
      if (!call) return { label, ok: false, value: "이 앱 버전엔 없음" };
      try {
        return { label, ok: true, value: show(await call()) };
      } catch (reason) {
        return {
          label,
          ok: false,
          value: `실패 — ${describeBridgeError(reason)}`,
        };
      }
    };
    const next = await Promise.all([
      probe(
        "앱 버전",
        () => bridge.version(),
        (v) => String(v),
      ),
      probe(
        "앱 상태",
        () => bridge.status(),
        // 사람이 읽는 말로(제목 표시줄과 같은 글자). 모르는 단계는 원래 값을 괄호로 남겨 원격 진단에 쓴다.
        // 예전엔 「롤 connected · 단계 Lobby · PC 짝 됨」처럼 내부 값이 그대로 보였다(2026-12-10).
        (s) => {
          const label = lcuStatusLabel(s).text;
          const knownPhase =
            !s.phase ||
            [
              "None",
              "Lobby",
              "ChampSelect",
              "GameStart",
              "InProgress",
              "PreEndOfGame",
              "EndOfGame",
            ].includes(s.phase);
          return [
            knownPhase ? label : `${label} (${s.phase})`,
            s.paired ? "PC 연결됨" : "PC 연결 안 됨",
            s.pendingUpdate ? `새 버전 ${s.pendingUpdate} 받음` : null,
          ]
            .filter(Boolean)
            .join(" · ");
        },
      ),
      probe(
        "창 크기",
        bridge.windowSize ? () => bridge.windowSize!() : undefined,
        (w) => w.current,
      ),
      probe(
        "자동 실행",
        () => bridge.getAutostart(),
        (on) => (on ? "켜짐" : "꺼짐"),
      ),
    ]);
    next.push({
      label: "화면",
      ok: true,
      value: `${window.innerWidth}×${window.innerHeight} · 배율 ${window.devicePixelRatio}`,
    });
    setRows(next);
  }, [bridge]);

  // 처음 열 때 한 번 — 앱 본체에 묻는 외부 값이라 비동기로
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => {
      if (alive) void run();
    });
    return () => {
      alive = false;
    };
  }, [run]);

  if (!bridge) return null;

  const text = (rows ?? []).map((r) => `${r.label}: ${r.value}`).join("\n");

  return (
    <div data-desktop-diagnostics className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-text-primary">앱 진단</p>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => void run()}
            className="rounded-md bg-bg-tertiary px-2.5 py-1 text-xs font-semibold text-text-secondary hover:text-text-primary"
          >
            다시 확인
          </button>
          <button
            type="button"
            disabled={!rows}
            onClick={() => {
              void navigator.clipboard?.writeText(text).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
            className="rounded-md bg-bg-tertiary px-2.5 py-1 text-xs font-semibold text-text-secondary hover:text-text-primary disabled:opacity-40"
          >
            {copied ? "복사됨" : "복사"}
          </button>
        </div>
      </div>
      <dl className="divide-y divide-bg-tertiary rounded-lg bg-bg-tertiary/40 px-3 text-xs">
        {(rows ?? []).map((row) => (
          <div key={row.label} className="flex gap-3 py-2">
            <dt className="w-16 shrink-0 text-text-muted">{row.label}</dt>
            <dd
              className={`min-w-0 break-all ${row.ok ? "text-text-primary" : "text-accent-danger"}`}
            >
              {row.value}
            </dd>
          </div>
        ))}
        {!rows && <p className="py-2 text-text-muted">확인하는 중…</p>}
      </dl>
    </div>
  );
}
