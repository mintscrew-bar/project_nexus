"use client";

import { useState } from "react";
import type { BroadcastSettings } from "@nexus/types";

/**
 * 방송 조작 「화면 문구」 — 하단바 문구와 대기·휴식 화면 문구를 방송 중에 바로 바꾼다.
 *
 * - 묶음마다 켜기/끄기. 끄면 써 둔 문구는 남기고 화면엔 기본 문구가 나온다
 *   (하단바: 방 제목·진행 단계, 대기: 「곧 방송을 시작합니다」, 휴식: 「잠시 후 계속됩니다」).
 * - 대기·휴식은 같은 문구를 쓴다 — 둘 다 「지금은 경기 화면이 아니다」를 알리는 화면이라(사용자 결정 2026-12-08).
 * - 켜기/끄기는 누르는 즉시, 글은 「적용」(또는 Enter)으로 저장한다. 적용하면 꺼져 있어도 켠다.
 */

type Patch = Partial<
  Pick<BroadcastSettings, "title" | "subtitle" | "titleOn" | "pauseText">
>;

export function ScreenTextPanel({
  settings,
  onSave,
}: {
  settings: BroadcastSettings | null;
  onSave: (patch: Patch) => Promise<boolean>;
}) {
  if (!settings) {
    return <p className="text-xs text-white/40">설정을 불러오는 중…</p>;
  }
  return (
    <div className="flex flex-col gap-3" data-screen-text>
      <TextGroup
        // 서버 값이 바뀌면(다른 창에서 저장 등) 입력칸을 새 값으로 다시 맞춘다
        key={`lower-${settings.title ?? ""}-${settings.subtitle ?? ""}`}
        name="하단바"
        on={settings.titleOn}
        title={settings.title}
        subtitle={settings.subtitle}
        titlePlaceholder="비우면 방 제목"
        subtitlePlaceholder="비우면 진행 단계"
        titleMax={40}
        subtitleMax={60}
        onToggle={(on) => onSave({ titleOn: on })}
        onApply={(title, subtitle) =>
          onSave({ title, subtitle, titleOn: true })
        }
      />
      <TextGroup
        key={`pause-${settings.pauseText.title ?? ""}-${settings.pauseText.subtitle ?? ""}`}
        name="대기·휴식 화면"
        on={settings.pauseText.on}
        title={settings.pauseText.title}
        subtitle={settings.pauseText.subtitle}
        titlePlaceholder="비우면 「곧 방송을 시작합니다」·「잠시 후 계속됩니다」"
        subtitlePlaceholder="비우면 Standby · Be Right Back"
        titleMax={40}
        subtitleMax={60}
        onToggle={(on) => onSave({ pauseText: { ...settings.pauseText, on } })}
        onApply={(title, subtitle) =>
          onSave({ pauseText: { on: true, title, subtitle } })
        }
      />
    </div>
  );
}

function TextGroup({
  name,
  on,
  title,
  subtitle,
  titlePlaceholder,
  subtitlePlaceholder,
  titleMax,
  subtitleMax,
  onToggle,
  onApply,
}: {
  name: string;
  on: boolean;
  title: string | null;
  subtitle: string | null;
  titlePlaceholder: string;
  subtitlePlaceholder: string;
  titleMax: number;
  subtitleMax: number;
  onToggle: (on: boolean) => Promise<boolean>;
  onApply: (title: string | null, subtitle: string | null) => Promise<boolean>;
}) {
  const [titleDraft, setTitleDraft] = useState(title ?? "");
  const [subtitleDraft, setSubtitleDraft] = useState(subtitle ?? "");
  const [busy, setBusy] = useState(false);
  const clean = (v: string) => v.trim() || null;
  const dirty =
    clean(titleDraft) !== (title ?? null) ||
    clean(subtitleDraft) !== (subtitle ?? null);

  const run = async (job: () => Promise<boolean>) => {
    setBusy(true);
    try {
      await job();
    } finally {
      setBusy(false);
    }
  };
  const apply = () =>
    run(() => onApply(clean(titleDraft), clean(subtitleDraft)));

  const input =
    "w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none placeholder:text-white/25 focus:border-accent-primary";

  return (
    <div data-text-group={name}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-white/80">{name}</span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={`${name} 문구 ${on ? "끄기" : "켜기"}`}
          disabled={busy}
          onClick={() => run(() => onToggle(!on))}
          className={`flex items-center gap-2 rounded-md px-2 py-1 text-[11px] font-bold transition disabled:opacity-40 ${
            on ? "text-white" : "text-white/45 hover:text-white/70"
          }`}
        >
          {on ? "켜짐" : "꺼짐"}
          <span
            className={`relative h-4 w-7 rounded-full transition-colors ${
              on ? "bg-accent-primary" : "bg-white/15"
            }`}
          >
            <span
              className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${
                on ? "left-3.5" : "left-0.5"
              }`}
            />
          </span>
        </button>
      </div>
      {/* 꺼져 있으면 흐리게 — 화면엔 기본 문구가 나간다(써 둔 글은 남는다) */}
      <div
        className={`flex flex-col gap-1.5 transition-opacity ${on ? "" : "opacity-50"}`}
        onKeyDown={(event) => {
          if (event.key === "Enter" && dirty && !busy) void apply();
        }}
      >
        <input
          aria-label={`${name} 제목`}
          value={titleDraft}
          maxLength={titleMax}
          placeholder={titlePlaceholder}
          onChange={(event) => setTitleDraft(event.target.value)}
          className={input}
        />
        <div className="flex gap-1.5">
          <input
            aria-label={`${name} 보조 문구`}
            value={subtitleDraft}
            maxLength={subtitleMax}
            placeholder={subtitlePlaceholder}
            onChange={(event) => setSubtitleDraft(event.target.value)}
            className={input}
          />
          <button
            type="button"
            disabled={!dirty || busy}
            onClick={() => void apply()}
            className="shrink-0 rounded-md bg-accent-primary px-3 text-xs font-black text-accent-on transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-35"
          >
            적용
          </button>
        </div>
      </div>
    </div>
  );
}
