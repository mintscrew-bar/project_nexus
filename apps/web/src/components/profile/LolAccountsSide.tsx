"use client";

/**
 * 프로필 「연동된 계정」 탭 — 대표 계정을 크게, 그 안에 라인별 티어·선호 챔피언. 아래에 다른 계정 줄.
 *
 * 2026-11 게임 계정 관리 화면을 내 프로필로 합쳤다. 같은 화면이
 * - 남의 프로필: 보기 전용. 계정을 누르면 소환사 전적.
 * - 내 프로필: 대표 계정의 「티어 동기화」「라인·챔피언 수정」 단추, 계정마다 ⋯ 메뉴
 *   (대표 지정·티어 동기화·라인/선호 챔피언 수정·소환사 전적·연동 해제), 「계정 추가」.
 *   창은 예전 관리 화면의 것을 그대로 쓴다.
 *
 * 2026-12-19 시안 셋 가운데 「대표 계정을 크게」(B)를 골랐다.
 * - 상자 속 상자를 두지 않는다: 대표 계정 묶음 하나, 다른 계정 묶음 하나. 주 라인만 메인색 옅은 바탕.
 * - 라인 다섯은 늘 탑→서포터 순서로 다 보여 준다. 선호 챔피언은 라인당 5개까지라
 *   30px 아이콘이 한 줄에 셋, 다 채우면 두 줄이 된다(시안에서 확인하고 그대로 두기로 함).
 * - 폭은 놓인 칸 기준(container query, 560px). 좁으면(폰 328px) 라인이 가로 줄로 눕고,
 *   다른 계정 줄은 티어를 이름 아래로 내린다.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
} from "lucide-react";
import { ChampionImage } from "@/components/ChampionImage";
import { TierBadge } from "@/components/domain/TierBadge";
import { AddAccountModal } from "@/components/domain/AddAccountModal";
import { EditAccountModal } from "@/components/domain/EditAccountModal";
import { PositionIcon } from "@/app/[game]/tournaments/[id]/lobby/_components/icons";
import { ConfirmModal, Dropdown } from "@/components/ui";
import type { DropdownItem } from "@/components/ui/Dropdown";
import { useToast } from "@/components/ui/Toast";
import { useAuthStore } from "@/stores/auth-store";
import { useRiotStore, type RiotAccount } from "@/stores/riot-store";
import { getTierIcon } from "@/lib/tier-icon";
import { cn } from "@/lib/utils";

/** 라인을 보여 주는 순서 — 늘 다섯 다 */
const ROLES = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"] as const;

const ROLE_KO: Record<string, string> = {
  TOP: "탑",
  JUNGLE: "정글",
  MID: "미드",
  ADC: "원딜",
  SUPPORT: "서포터",
};

const TIER_KO: Record<string, string> = {
  IRON: "아이언",
  BRONZE: "브론즈",
  SILVER: "실버",
  GOLD: "골드",
  PLATINUM: "플래티넘",
  EMERALD: "에메랄드",
  DIAMOND: "다이아",
  MASTER: "마스터",
  GRANDMASTER: "그랜드마스터",
  CHALLENGER: "챌린저",
};

/** 「에메랄드 IV」. 마스터 이상은 단계가 없다. 티어가 없으면 null */
function tierText(tier?: string | null, rank?: string | null) {
  if (!tier || tier === "UNRANKED") return null;
  const high = ["MASTER", "GRANDMASTER", "CHALLENGER"].includes(tier);
  return `${TIER_KO[tier] ?? tier}${high || !rank ? "" : ` ${rank}`}`;
}

/** 프로필 응답과 Riot 스토어가 같이 쓰는 최소 계정 모양 */
export interface SideAccount {
  id: string;
  gameName: string;
  tagLine: string;
  tier: string | null;
  rank: string | null;
  lp: number | null;
  peakTier?: string | null;
  peakRank?: string | null;
  /** 라인마다 따로 적어 둔 티어 */
  roleTiers?: Array<{ role: string; tier: string; rank: string }> | null;
  mainRole: string | null;
  subRole: string | null;
  isPrimary: boolean;
  championPreferences?: Array<{
    role: string;
    championId: string;
    order: number;
  }>;
}

/** 대표 계정의 선호 챔피언을 라인별로 — 등록한 순서대로, 라인당 최대 5개 */
function groupPreferred(account?: SideAccount | null) {
  const grouped: Record<string, string[]> = {};
  for (const pref of [...(account?.championPreferences ?? [])].sort(
    (a, b) => a.order - b.order,
  )) {
    (grouped[pref.role] ??= []).push(pref.championId);
  }
  for (const role of Object.keys(grouped))
    grouped[role] = grouped[role].slice(0, 5);
  return grouped;
}

function PillButton({
  icon: Icon,
  label,
  onClick,
  busy = false,
}: {
  icon: typeof Plus;
  label: string;
  onClick: () => void;
  /** 처리 중 — 아이콘을 돌리고 누르지 못하게 */
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-bg-tertiary px-2.5 py-1 text-xs font-bold text-text-secondary transition-colors hover:bg-bg-elevated hover:text-text-primary disabled:opacity-60"
    >
      <Icon className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
      {label}
    </button>
  );
}

/** 주 라인·부 라인 아이콘 (부 라인은 옅게) */
function LaneIcons({ account }: { account: SideAccount }) {
  const roles = [account.mainRole, account.subRole].filter(
    (r): r is string => !!r,
  );
  return (
    <span
      className="flex shrink-0 items-center gap-1.5 text-text-tertiary"
      title={roles.map((r) => ROLE_KO[r] ?? r).join(" / ")}
    >
      {roles.map((r, i) => (
        <PositionIcon
          key={r}
          position={r}
          className="!h-4 !w-4"
          opacity={i === 0 ? 1 : 0.5}
        />
      ))}
    </span>
  );
}

export function LolAccountsSide({
  accounts: profileAccounts,
  own,
  showAccounts = true,
  showPreferred = true,
  gamePrefix,
  getChampionKey,
  getChampionName,
  onChanged,
}: {
  /** 프로필 응답의 계정 (남의 프로필·첫 화면용) */
  accounts: SideAccount[];
  /** 내 프로필이면 관리 버튼·창을 붙인다 */
  own: boolean;
  /** 공개 설정 — Riot 계정 공개 / 챔피언 통계 공개 (내 프로필은 항상 보인다) */
  showAccounts?: boolean;
  showPreferred?: boolean;
  gamePrefix: string;
  getChampionKey: (championId: string) => string;
  getChampionName: (championId: string) => string;
  /** 계정이 바뀌면 — 프로필을 다시 불러오게 한다 */
  onChanged: () => void;
}) {
  const router = useRouter();
  const { addToast } = useToast();
  const { fetchUser } = useAuthStore();
  const {
    accounts: storeAccounts,
    fetchAccounts,
    setPrimaryAccount,
    syncAccount,
    deleteAccount,
  } = useRiotStore();
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<RiotAccount | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // 내 프로필이면 관리용 최신 목록(Riot 스토어)을 받는다
  useEffect(() => {
    if (own) void fetchAccounts();
  }, [own, fetchAccounts]);

  const accounts: SideAccount[] =
    own && storeAccounts.length > 0
      ? (storeAccounts as unknown as SideAccount[])
      : profileAccounts;
  const sorted = [...accounts].sort(
    (a, b) => Number(b.isPrimary) - Number(a.isPrimary),
  );
  const primary = sorted[0] ?? null;
  const rest = sorted.slice(1);
  const preferred = groupPreferred(primary);
  const hasPreferred = Object.keys(preferred).length > 0;

  const refresh = useCallback(async () => {
    await Promise.all([fetchAccounts(), fetchUser()]);
    onChanged();
  }, [fetchAccounts, fetchUser, onChanged]);

  const run = async (
    id: string,
    job: () => Promise<unknown>,
    ok: string,
    fail: string,
  ) => {
    setBusyId(id);
    try {
      await job();
      await refresh();
      if (ok) addToast(ok, "success");
    } catch {
      addToast(fail, "error");
    } finally {
      setBusyId(null);
    }
  };

  const sync = (id: string) =>
    void run(id, () => syncAccount(id), "", "계정 동기화에 실패했습니다.");

  /** 수정 창은 Riot 스토어의 계정 객체가 필요하다 */
  const openEdit = (id: string) => {
    const target = storeAccounts.find((a) => a.id === id);
    if (target) setEditing(target);
  };

  const summonerHref = (a: SideAccount) =>
    `${gamePrefix}/matches/summoner/${encodeURIComponent(a.gameName)}/${encodeURIComponent(a.tagLine)}`;

  /** ⋯ 메뉴 — 대표 계정은 단추로 꺼내 둔 동기화·수정을 빼고 쓴다 */
  const menuItems = (a: SideAccount, omit: string[] = []): DropdownItem[] =>
    [
      ...(a.isPrimary
        ? []
        : [
            {
              key: "primary",
              label: "대표 계정으로 지정",
              icon: <Star className="h-4 w-4" />,
              onClick: () =>
                void run(
                  a.id,
                  () => setPrimaryAccount(a.id),
                  "대표 계정이 변경되었습니다.",
                  "대표 계정 설정에 실패했습니다.",
                ),
            },
          ]),
      {
        key: "sync",
        label: "티어 동기화",
        icon: <RefreshCw className="h-4 w-4" />,
        onClick: () => sync(a.id),
      },
      {
        key: "edit",
        label: "라인·챔피언 수정",
        icon: <Pencil className="h-4 w-4" />,
        onClick: () => openEdit(a.id),
      },
      {
        key: "open",
        label: "소환사 전적 보기",
        icon: <ExternalLink className="h-4 w-4" />,
        onClick: () => router.push(summonerHref(a)),
      },
      {
        key: "delete",
        label: "연동 해제",
        icon: <Trash2 className="h-4 w-4" />,
        danger: true,
        onClick: () => setConfirmDeleteId(a.id),
      },
    ].filter((item) => !omit.includes(item.key));

  const menu = (a: SideAccount, omit?: string[]) => (
    <Dropdown
      align="right"
      trigger={
        <button
          type="button"
          disabled={busyId === a.id}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-text-tertiary hover:bg-bg-tertiary hover:text-text-primary disabled:opacity-50"
          aria-label={`${a.gameName} 계정 메뉴`}
        >
          {busyId === a.id ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <MoreHorizontal className="h-4 w-4" />
          )}
        </button>
      }
      items={menuItems(a, omit)}
    />
  );

  // 공개 설정 — 내 프로필은 다 보인다. 계정(티어 포함)과 선호 챔피언은 따로 가릴 수 있다
  const accountsVisible = own || showAccounts;
  const preferredVisible = own || showPreferred;
  const laneTier = (role: string) => {
    if (!accountsVisible) return null;
    const t = primary?.roleTiers?.find((r) => r.role === role);
    return tierText(t?.tier, t?.rank);
  };
  const showHeader = accountsVisible && !!primary;
  const showLanes =
    !!primary &&
    (own ||
      (preferredVisible && hasPreferred) ||
      ROLES.some((role) => laneTier(role)));
  if (!own && !showHeader && !showLanes) return null;

  const primaryTier = tierText(primary?.tier, primary?.rank);
  const primaryPeak = tierText(primary?.peakTier, primary?.peakRank);
  const emblem = getTierIcon(primary?.tier);

  /** 대표 계정 이름·티어 — 남의 프로필에서는 통째로 소환사 전적 링크 */
  const primaryIdentity = primary && (
    <>
      {emblem && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={emblem}
          alt=""
          className="h-12 w-12 shrink-0 object-contain [@container(min-width:560px)]:h-16 [@container(min-width:560px)]:w-16"
        />
      )}
      <span className="block min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-lg font-black tracking-[-0.02em] text-text-primary [@container(min-width:560px)]:text-xl">
            {primary.gameName}
          </span>
          <span className="shrink-0 text-sm text-text-tertiary">
            #{primary.tagLine}
          </span>
          {primary.isPrimary && (
            <span className="shrink-0 whitespace-nowrap rounded-full bg-accent-primary/20 px-2 py-0.5 text-[10px] font-bold text-accent-primary">
              대표
            </span>
          )}
        </span>
        <span className="mt-0.5 block text-sm text-text-secondary">
          <b className="text-text-primary">{primaryTier ?? "언랭크"}</b>
          {primaryTier && (
            <span className="tabular-nums"> · {primary.lp ?? 0} LP</span>
          )}
          {primaryPeak && (
            <span className="ml-2 whitespace-nowrap text-text-tertiary">
              최고 {primaryPeak}
            </span>
          )}
        </span>
      </span>
    </>
  );

  /** 다른 계정의 티어·LP */
  const tierLine = (a: SideAccount) => (
    <span className="flex items-center gap-2 text-xs">
      <TierBadge
        tier={a.tier ?? undefined}
        rank={a.rank ?? undefined}
        size="sm"
      />
      {a.tier && (
        <span className="whitespace-nowrap font-semibold tabular-nums text-text-secondary">
          {a.lp ?? 0} LP
        </span>
      )}
    </span>
  );

  return (
    <>
      <div className="space-y-6 [container-type:inline-size]">
        {!primary ? (
          // 내 프로필인데 연동한 계정이 없을 때
          <div className="rounded-xl bg-bg-secondary px-4 py-8 text-center">
            <p className="text-sm text-text-secondary">
              연동한 Riot 계정이 없습니다
            </p>
            <div className="mt-3 flex justify-center">
              <PillButton
                icon={Plus}
                label="계정 추가"
                onClick={() => setShowAdd(true)}
              />
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl bg-bg-secondary">
            {showHeader ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4">
                {own ? (
                  <div className="flex min-w-0 flex-1 items-center gap-3 [@container(min-width:560px)]:gap-4">
                    {primaryIdentity}
                  </div>
                ) : (
                  <Link
                    href={summonerHref(primary)}
                    title="소환사 전적 보기"
                    className="flex min-w-0 flex-1 items-center gap-3 [@container(min-width:560px)]:gap-4"
                  >
                    {primaryIdentity}
                    <ExternalLink className="h-4 w-4 shrink-0 text-text-tertiary" />
                  </Link>
                )}
                {own && (
                  // 좁으면 단추 줄을 이름 아래로 내린다(옆에 두면 이름 칸이 0으로 눌린다)
                  <div className="flex w-full items-center gap-2 [@container(min-width:560px)]:w-auto">
                    <PillButton
                      icon={RefreshCw}
                      label="티어 동기화"
                      busy={busyId === primary.id}
                      onClick={() => sync(primary.id)}
                    />
                    <PillButton
                      icon={Pencil}
                      label="라인·챔피언 수정"
                      onClick={() => openEdit(primary.id)}
                    />
                    <span className="ml-auto [@container(min-width:560px)]:ml-0">
                      {menu(primary, ["sync", "edit"])}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              // 계정은 가리고 선호 챔피언만 공개한 사람
              <h3 className="px-4 pt-3 text-sm font-bold text-text-secondary">
                라인별 선호 챔피언
              </h3>
            )}

            {showLanes && (
              <div
                className={cn(
                  "grid grid-cols-1 [@container(min-width:560px)]:grid-cols-5",
                  showHeader && "border-t border-bg-tertiary/70",
                )}
              >
                {ROLES.map((role) => {
                  const champions = preferredVisible
                    ? (preferred[role] ?? [])
                    : [];
                  const tier = laneTier(role);
                  const isMain = role === primary.mainRole;
                  const isSub = !isMain && role === primary.subRole;
                  return (
                    <div
                      key={role}
                      className={cn(
                        "flex min-w-0 items-center gap-3 px-4 py-2 [@container(min-width:560px)]:block [@container(min-width:560px)]:px-3 [@container(min-width:560px)]:py-3",
                        isMain && "bg-accent-primary/[0.09]",
                      )}
                    >
                      <div className="w-[76px] shrink-0 [@container(min-width:560px)]:w-auto">
                        <p className="flex items-center gap-1.5 whitespace-nowrap text-xs font-bold text-text-primary">
                          <PositionIcon
                            position={role}
                            className="!h-3.5 !w-3.5"
                          />
                          {ROLE_KO[role]}
                          {(isMain || isSub) && (
                            <span className="text-[10px] text-accent-primary">
                              {isMain ? "주" : "부"}
                            </span>
                          )}
                        </p>
                        {/* 라인 티어가 없는 라인도 줄 높이는 지켜 챔피언 줄이 어긋나지 않게 */}
                        <p className="mt-0.5 min-h-[16px] whitespace-nowrap text-[11px] text-text-tertiary">
                          {tier}
                        </p>
                      </div>
                      {preferredVisible && (
                        <div className="flex min-h-[30px] min-w-0 flex-wrap items-center gap-1 [@container(min-width:560px)]:mt-2">
                          {champions.length === 0 ? (
                            <span className="text-[11px] text-text-muted">
                              선호 챔피언 없음
                            </span>
                          ) : (
                            champions.map((id) => (
                              <span
                                key={id}
                                title={getChampionName(id)}
                                className="block shrink-0"
                              >
                                <ChampionImage
                                  championKey={getChampionKey(id)}
                                  size={30}
                                  className="block rounded-md"
                                />
                              </span>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 다른 계정 — 내 프로필은 계정이 하나뿐이어도 「계정 추가」를 여기 둔다 */}
        {primary && accountsVisible && (rest.length > 0 || own) && (
          <div>
            <div className="mb-2 flex min-h-[26px] items-center">
              {rest.length > 0 && (
                <>
                  <h3 className="text-sm font-bold text-text-secondary">
                    다른 계정
                  </h3>
                  <span className="ml-2 text-xs tabular-nums text-text-muted">
                    {rest.length}개
                  </span>
                </>
              )}
              {own && (
                <span className="ml-auto">
                  <PillButton
                    icon={Plus}
                    label="계정 추가"
                    onClick={() => setShowAdd(true)}
                  />
                </span>
              )}
            </div>
            {rest.length > 0 && (
              <div className="overflow-hidden rounded-xl bg-bg-secondary">
                {rest.map((a) => {
                  const peak = tierText(a.peakTier, a.peakRank);
                  const row = (
                    <>
                      <span className="min-w-0">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-sm font-bold tracking-[-0.02em] text-text-primary">
                            {a.gameName}
                          </span>
                          <span className="shrink-0 text-xs text-text-tertiary">
                            #{a.tagLine}
                          </span>
                        </span>
                        {/* 좁으면 티어·라인을 이름 아래로 */}
                        <span className="mt-1 flex items-center gap-2 [@container(min-width:560px)]:hidden">
                          {tierLine(a)}
                          <span className="ml-auto">
                            <LaneIcons account={a} />
                          </span>
                        </span>
                      </span>
                      <span className="hidden [@container(min-width:560px)]:block">
                        {tierLine(a)}
                      </span>
                      <span className="hidden whitespace-nowrap text-xs text-text-muted [@container(min-width:560px)]:block">
                        {peak ? `최고 ${peak}` : ""}
                      </span>
                      <span className="hidden [@container(min-width:560px)]:block">
                        <LaneIcons account={a} />
                      </span>
                    </>
                  );
                  const rowClass =
                    "grid grid-cols-[minmax(0,1fr)_28px] items-center gap-3 px-3 py-2.5 [@container(min-width:560px)]:grid-cols-[minmax(0,1fr)_188px_120px_48px_28px]";
                  // 남의 프로필은 줄 전체가 소환사 전적 링크, 내 프로필은 ⋯ 메뉴로 동작
                  return own ? (
                    <div key={a.id} className={rowClass}>
                      {row}
                      {menu(a)}
                    </div>
                  ) : (
                    <Link
                      key={a.id}
                      href={summonerHref(a)}
                      title="소환사 전적 보기"
                      className={cn(
                        rowClass,
                        "transition-colors hover:bg-bg-tertiary/50",
                      )}
                    >
                      {row}
                      <ExternalLink className="h-3.5 w-3.5 justify-self-center text-text-tertiary" />
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {own && (
        <>
          <AddAccountModal
            isOpen={showAdd}
            onClose={() => setShowAdd(false)}
            onAccountAdded={() => {
              setShowAdd(false);
              void refresh();
            }}
          />
          <EditAccountModal
            isOpen={!!editing}
            onClose={() => setEditing(null)}
            onAccountUpdated={() => void refresh()}
            account={editing}
          />
          <ConfirmModal
            isOpen={!!confirmDeleteId}
            onClose={() => setConfirmDeleteId(null)}
            onConfirm={async () => {
              const id = confirmDeleteId;
              setConfirmDeleteId(null);
              if (id)
                await run(
                  id,
                  () => deleteAccount(id),
                  "계정 연동을 해제했습니다.",
                  "계정 삭제에 실패했습니다.",
                );
            }}
            title="계정 연동 해제"
            message="이 Riot 계정의 연동을 해제할까요? 다시 쓰려면 새로 연동해야 합니다."
            confirmText="해제"
            cancelText="취소"
            variant="danger"
            isLoading={!!busyId}
          />
        </>
      )}
    </>
  );
}
