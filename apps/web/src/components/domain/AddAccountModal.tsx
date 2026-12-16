import { useState, useEffect } from "react";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Label } from "@/components/ui/Label";
import { useRiotStore } from "@/stores/riot-store";
import { riotApi } from "@/lib/api-client";
import { useDdragonStore } from "@/stores/ddragon-store";
import { X, Loader2, AlertCircle, Check, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { ChampionSelector } from "./ChampionSelector";
import {
  createEmptyLineTiers,
  LineTierMap,
  LineTierSelector,
  toLineTierPayload,
} from "./LineTierSelector";
import Image from "next/image";
import { getRoleIcon } from "@/lib/role-icon";
import { useResetOn } from "@/hooks/useResetOn";
import { useOpenCount } from "@/hooks/useOpenCount";

// Define specific props for the new AddAccountModal
interface AddAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAccountAdded: () => void; // Callback when an account is successfully added
}

type Role = "TOP" | "JUNGLE" | "MID" | "ADC" | "SUPPORT";
const ROLES: Role[] = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
const ROLE_LABEL: Record<Role, string> = {
  TOP: "탑",
  JUNGLE: "정글",
  MID: "미드",
  ADC: "원딜",
  SUPPORT: "서폿",
};
/** 라인마다 골라야 하는 선호 챔피언 수(서버도 같은 수를 검사한다) */
const MIN_CHAMPIONS = 3;
/** 「롤 숙련도 높은 챔피언」으로 권하는 수 — 라이엇 숙련도 점수 높은 순 */
const SUGGESTED_COUNT = 10;
const APEX_TIERS = ["MASTER", "GRANDMASTER", "CHALLENGER"];

/**
 * 가입(롤 계정 연동) 네 단계 — 2026-12-16 다시 짬.
 * 예전엔 「Riot ID → 최고 티어·다섯 라인 티어(선택) → 라인과 챔피언 한 화면」이라 무엇을 얼마나 해야 끝나는지
 * 안 보였다(게시판 "포지션별 주챔 설정 귀찮은거 빼고"). 한 화면에 할 일 하나씩, 조건이 차면 「다음」에 불이 들어온다.
 * 나머지 세 라인 티어는 2단계에서 적을 수 있지만 선택 사항이다(안 적고 넘어가도 된다고 적어 둔다).
 * 최고 티어와 나머지 라인의 챔피언은 가입에서 빼고 계정 수정에서 받는다.
 */
const STEPS = ["Riot ID", "주·부 라인", "주 라인 챔피언", "부 라인 챔피언"];

function AddAccountModalInner({
  isOpen,
  onClose,
  onAccountAdded,
}: AddAccountModalProps) {
  const {
    registerAccount,
    isLoading: storeLoading,
    error: storeError,
    reset: resetRiotStore,
    clearError: clearRiotStoreError,
  } = useRiotStore();

  const {
    champions,
    fetchChampions,
    isLoading: championsLoading,
  } = useDdragonStore();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  // Riot ID 는 "이름#태그" 한 칸으로 받는다 — 롤 클라이언트에서 복사하면 한 덩어리로 오기 때문
  const [riotIdInput, setRiotIdInput] = useState("");
  // 이 창에서 낸 오류 — 스토어 오류가 새로 오면 비워서 스토어 오류가 보이게 한다
  // (예전엔 효과에서 setLocalError(storeError) 로 덮었다, set-state-in-effect)
  const [ownError, setLocalError] = useResetOn<string | null>(null, storeError);
  const localError = ownError ?? storeError ?? null;
  // 등록 시 사용할 라이엇 ID 스냅샷 — 1단계 통과 후 마지막 등록에서 그대로 전달
  const [pendingRiotId, setPendingRiotId] = useState<{
    gameName: string;
    tagLine: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // 1단계에서 Riot ID 를 실제로 조회하는 중인지 (전적 검색과 같은 API)
  const [isCheckingRiotId, setIsCheckingRiotId] = useState(false);
  // 조회로 확인된 계정 — 뒤 단계 위에 "이 계정으로 등록한다"고 보여 준다
  const [confirmedSummoner, setConfirmedSummoner] = useState<{
    gameName: string;
    tagLine: string;
    summonerLevel?: number;
  } | null>(null);
  // 조회로 받은 솔로랭크 티어 — 라인 티어를 손대지 않은 라인의 기본값
  const [soloTier, setSoloTier] = useState<LineTierMap[Role]>({
    tier: "",
    rank: "IV",
    lp: null,
  });
  // 라인 티어 — 사용자가 고친 라인만 들어 있다(안 고친 라인은 soloTier)
  const [editedTiers, setEditedTiers] = useState<Partial<LineTierMap>>({});
  // 롤 숙련도 높은 챔피언(라이엇 숙련도 순, key)
  const [suggestedKeys, setSuggestedKeys] = useState<string[]>([]);

  // 라인 & 챔피언
  const [mainRole, setMainRole] = useState<Role>("MID");
  const [subRole, setSubRole] = useState<Role>("ADC");
  const [championsByRole, setChampionsByRole] = useState<
    Record<Role, string[]>
  >({
    TOP: [],
    JUNGLE: [],
    MID: [],
    ADC: [],
    SUPPORT: [],
  });

  // 열면 챔피언 목록을 받고, 닫으면 Riot 스토어를 비운다(바깥 상태만 다룬다).
  // 입력값은 열 때마다 창을 새로 만들어(useOpenCount key) 처음 값으로 돌아간다.
  useEffect(() => {
    if (isOpen) fetchChampions();
    else resetRiotStore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleClearError = () => {
    setLocalError(null);
    setShowCloseWarning(false);
    clearRiotStoreError();
  };

  // step 1: Riot ID 를 정리·검사한 뒤 전적 검색과 같은 API 로 실제 계정이 있는지 확인하고 다음 단계로.
  const handleSummonerSubmit = async () => {
    handleClearError();
    // 롤 클라이언트에서 복사하면 붙는 보이지 않는 방향 표시 문자를 걷고,
    // 한글 자판의 전각 ＃ 도 # 로 받는다. (서버도 같은 규칙으로 한 번 더 정리 — riot-id.util.ts)
    const invisible = /[\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g;
    const cleaned = riotIdInput
      .replace(invisible, "")
      .replace(/\uFF03/g, "#")
      .trim();
    // 라이엇 이름·태그에는 # 를 쓸 수 없으니 마지막 # 로 나눈다
    const hashAt = cleaned.lastIndexOf("#");
    if (hashAt < 0) {
      setLocalError(
        "Riot ID를 이름#태그 형식으로 입력해주세요. (예: Hide on bush#KR1)",
      );
      return;
    }
    const cleanedGameName = cleaned.slice(0, hashAt).replace(/#/g, "").trim();
    const cleanedTagLine = cleaned.slice(hashAt + 1).trim();
    if (!cleanedGameName) {
      setLocalError("# 앞에 소환사 이름을 입력해주세요.");
      return;
    }
    // 라이엇 태그는 3~5글자다. 여기서 바로 막지 않으면 역할·챔피언까지 다 고른 뒤
    // 마지막 등록에서야 서버 오류가 떴다.
    if (cleanedTagLine.length < 3 || cleanedTagLine.length > 5) {
      setLocalError(
        `# 뒤의 태그는 3~5글자입니다. (예: KR1) 입력한 태그: ${cleanedTagLine || "(없음)"}`,
      );
      return;
    }
    // 전적 검색과 같은 API 로 바로 조회한다. 예전엔 역할·챔피언까지 다 고른 마지막 등록에서야
    // 처음 조회해서, 없는 Riot ID 를 넣으면 끝에 가서야 실패했다.
    // (검색 결과는 서버에 2분 캐시돼 마지막 등록에서 Riot 을 다시 부르지 않는다)
    setIsCheckingRiotId(true);
    try {
      const summoner = await riotApi.getSummoner(
        cleanedGameName,
        cleanedTagLine,
      );
      // Riot 이 돌려준 정확한 표기(대소문자 등)로 등록한다
      const confirmed = {
        gameName: summoner?.gameName || cleanedGameName,
        tagLine: summoner?.tagLine || cleanedTagLine,
        summonerLevel: summoner?.summonerLevel,
      };
      setRiotIdInput(`${confirmed.gameName}#${confirmed.tagLine}`);
      setConfirmedSummoner(confirmed);
      setPendingRiotId({
        gameName: confirmed.gameName,
        tagLine: confirmed.tagLine,
      });
      // 주·부 라인 티어는 솔로랭크 티어로 미리 채워 둔다 — 다르면 2단계에서 고친다
      const tier =
        typeof summoner?.tier === "string" && summoner.tier !== "UNRANKED"
          ? summoner.tier
          : "";
      setSoloTier({
        tier,
        rank: tier && !APEX_TIERS.includes(tier) ? summoner?.rank || "IV" : "",
        lp: APEX_TIERS.includes(tier) ? (summoner?.leaguePoints ?? null) : null,
      });
      // 롤 숙련도 높은 챔피언(라이엇 champion-mastery, 이 롤 계정 것) — 챔피언 단계에서 먼저 권한다.
      // 우리 사이트 기록이 아니라서 처음 가입하는 사람도 나온다. 못 받거나 숙련도가 없으면 그 줄만 안 보인다
      riotApi
        .getSummonerMastery(confirmed.gameName, confirmed.tagLine)
        .then((list) =>
          setSuggestedKeys(
            [...list]
              .sort((a, b) => b.championPoints - a.championPoints)
              .slice(0, SUGGESTED_COUNT)
              .map((m) => String(m.championId)),
          ),
        )
        .catch(() => {});
      setStep(2);
    } catch (err: any) {
      const status = err?.response?.status;
      const serverMsg = err?.response?.data?.message;
      // 서버가 한국어로 사유를 주면(예: 한국 서버 롤 기록 없음) 그대로, 아니면 상황별 안내
      const koreanServerMsg =
        typeof serverMsg === "string" && /[가-힣]/.test(serverMsg)
          ? serverMsg
          : null;
      if (koreanServerMsg) {
        setLocalError(koreanServerMsg);
      } else if (status === 404) {
        setLocalError(
          `Riot ID "${cleanedGameName}#${cleanedTagLine}"을(를) 찾을 수 없습니다. 롤 클라이언트에 보이는 Riot ID와 같은지 확인해주세요.`,
        );
      } else if (status === 429) {
        setLocalError("요청이 많아 잠시 후 다시 시도해주세요.");
      } else {
        setLocalError(
          "Riot ID를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.",
        );
      }
    } finally {
      setIsCheckingRiotId(false);
    }
  };

  const handleGoBack = () => {
    handleClearError();
    if (step === 2) {
      setStep(1);
      setPendingRiotId(null);
      setConfirmedSummoner(null);
      return;
    }
    if (step === 3) setStep(2);
    if (step === 4) setStep(3);
  };

  // 라인 티어 — 주·부 라인은 손대지 않았으면 솔로랭크 티어, 나머지 라인은 적은 것만(안 적으면 비움)
  const laneTiers: LineTierMap = {
    ...createEmptyLineTiers(),
    ...editedTiers,
    [mainRole]: editedTiers[mainRole] ?? soloTier,
    [subRole]: editedTiers[subRole] ?? soloTier,
  };
  const otherRoles = ROLES.filter((r) => r !== mainRole && r !== subRole);

  // 단계마다 넘어갈 조건과, 안 찼을 때 남은 일 한 줄
  const mainCount = championsByRole[mainRole].length;
  const subCount = championsByRole[subRole].length;
  const sameRole = mainRole === subRole;
  const ready =
    step === 1
      ? riotIdInput.trim().length > 0
      : step === 2
        ? !sameRole
        : step === 3
          ? mainCount >= MIN_CHAMPIONS
          : subCount >= MIN_CHAMPIONS;
  const todo =
    step === 1
      ? "Riot ID를 이름#태그로 적어 주세요"
      : step === 2
        ? "주 라인과 부 라인을 서로 다르게 골라 주세요"
        : step === 3
          ? `${ROLE_LABEL[mainRole]} 챔피언을 ${MIN_CHAMPIONS - mainCount}개 더 골라 주세요`
          : `${ROLE_LABEL[subRole]} 챔피언을 ${MIN_CHAMPIONS - subCount}개 더 골라 주세요`;

  const [showCloseWarning, setShowCloseWarning] = useState(false);

  const handleClose = () => {
    // 라인까지 고른 뒤에 닫으려 하면 한 번 되묻는다
    if (step >= 3 && !showCloseWarning) {
      setShowCloseWarning(true);
      setLocalError(
        "선호 챔피언까지 골라야 내전에 참가할 수 있어요. 닫으려면 한 번 더 눌러 주세요.",
      );
      return;
    }
    setShowCloseWarning(false);
    onClose();
  };

  const handleRegister = async () => {
    handleClearError();
    if (!pendingRiotId) {
      setLocalError("소환사 정보가 비어 있습니다. 처음부터 다시 시도해주세요.");
      setStep(1);
      return;
    }
    setIsSubmitting(true);
    try {
      await registerAccount({
        gameName: pendingRiotId.gameName,
        tagLine: pendingRiotId.tagLine,
        mainRole: mainRole,
        subRole: subRole,
        // 주·부 라인 것만 보낸다 — 고르다 라인을 바꿔 남은 다른 라인의 선택은 버린다
        championsByRole: {
          ...{ TOP: [], JUNGLE: [], MID: [], ADC: [], SUPPORT: [] },
          [mainRole]: championsByRole[mainRole],
          [subRole]: championsByRole[subRole],
        },
        roleTiers: toLineTierPayload(laneTiers),
      });
      onAccountAdded();
      onClose();
    } catch (err: any) {
      // 백엔드 에러 메시지 우선 (axios "Request failed with status code 400" 대신 실제 사유 노출)
      const msg = err?.response?.data?.message || err?.message;
      setLocalError(
        Array.isArray(msg)
          ? msg.join("\n")
          : msg || "계정 등록에 실패했습니다.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const isLoading = isSubmitting || storeLoading || isCheckingRiotId;

  const handleNext = () => {
    if (!ready || isLoading) return;
    handleClearError();
    if (step === 1) void handleSummonerSubmit();
    else if (step === 2) setStep(3);
    else if (step === 3) setStep(4);
    else void handleRegister();
  };

  const championRole = step === 4 ? subRole : mainRole;
  const championCount = step === 4 ? subCount : mainCount;

  const description =
    step === 1
      ? "롤 클라이언트의 Riot ID를 그대로 붙여 넣으면 돼요. 예: Hide on bush#KR1"
      : step === 2
        ? "주로 가는 라인과, 못 갈 때 대신 갈 라인을 골라 주세요. 티어는 솔로랭크 티어로 채워 뒀고 라인 실력이 다르면 고치면 돼요."
        : `${ROLE_LABEL[championRole]}에서 자주 쓰는 챔피언을 ${MIN_CHAMPIONS}개 이상 골라 주세요. 경매와 팀 구성 때 팀장이 봐요.`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Riot 계정 추가"
      size="lg"
    >
      {/* 지금 어디쯤인지 — 끝난 단계는 체크, 지금 단계는 강조 */}
      <ol className="mb-4 grid grid-cols-4 gap-1.5" aria-label="가입 단계">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const done = n < step;
          const now = n === step;
          return (
            <li key={label} aria-current={now ? "step" : undefined}>
              <span
                className={cn(
                  "block h-1 rounded-full",
                  done || now ? "bg-accent-primary" : "bg-bg-tertiary",
                  done && "opacity-60",
                )}
              />
              <span
                className={cn(
                  "mt-1.5 flex items-center gap-1 whitespace-nowrap text-[11px] font-bold",
                  now
                    ? "text-text-primary"
                    : done
                      ? "text-text-secondary"
                      : "text-text-muted",
                )}
              >
                {done ? (
                  <Check className="h-3 w-3 text-accent-primary" />
                ) : (
                  <span className="tabular-nums">{n}</span>
                )}
                {label}
              </span>
            </li>
          );
        })}
      </ol>

      {localError && (
        <div className="mb-4 p-3 bg-accent-danger/10 border border-accent-danger rounded-lg flex items-center gap-2">
          <AlertCircle className="w-5 h-5 text-accent-danger" />
          <p className="text-sm text-accent-danger whitespace-pre-line">
            {localError}
          </p>
        </div>
      )}

      <p className="mb-4 text-sm leading-6 text-text-secondary">
        {description}
      </p>

      {/* 1단계에서 조회로 확인된 계정 — 어떤 계정으로 등록되는지 끝까지 보이게 */}
      {step > 1 && confirmedSummoner && (
        <div className="mb-4 flex items-center gap-2 rounded-lg bg-bg-tertiary px-3 py-2 text-sm">
          <Check className="h-4 w-4 flex-none text-accent-success" />
          <span className="font-bold text-text-primary">
            {confirmedSummoner.gameName}
            <span className="font-medium text-text-muted">
              #{confirmedSummoner.tagLine}
            </span>
          </span>
          {confirmedSummoner.summonerLevel != null && (
            <span className="text-xs text-text-muted">
              레벨 {confirmedSummoner.summonerLevel}
            </span>
          )}
        </div>
      )}

      {step === 1 && (
        <div>
          <div className="mb-1 flex items-center gap-1.5">
            <Label htmlFor="riotId">Riot ID</Label>
            <InlineHelp text="롤 클라이언트 왼쪽 위 내 이름 옆에 보이는 「이름#태그」예요." />
          </div>
          <Input
            id="riotId"
            placeholder="예: Hide on bush#KR1"
            value={riotIdInput}
            onChange={(e) => setRiotIdInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleNext();
            }}
            disabled={isLoading}
            autoFocus
          />
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            {(
              [
                ["주 라인", mainRole, setMainRole],
                ["부 라인", subRole, setSubRole],
              ] as const
            ).map(([label, value, setValue]) => (
              <div key={label}>
                <Label className="text-xs text-text-tertiary">{label}</Label>
                <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                  {ROLES.map((r) => (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={value === r}
                      onClick={() => {
                        setValue(r);
                        handleClearError();
                      }}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-lg py-2 text-xs font-bold transition-colors",
                        value === r
                          ? "bg-accent-primary text-accent-on"
                          : "bg-bg-tertiary text-text-secondary hover:text-text-primary",
                      )}
                    >
                      <Image
                        src={getRoleIcon(r) || ""}
                        alt=""
                        width={18}
                        height={18}
                        unoptimized
                      />
                      {ROLE_LABEL[r]}
                    </button>
                  ))}
                </div>
                {/* 그 라인의 티어 — 솔로랭크 티어가 미리 들어 있다 */}
                <div className="mt-2.5">
                  <LineTierSelector
                    bare
                    roles={[value]}
                    value={laneTiers}
                    onChange={(next) =>
                      setEditedTiers((prev) => ({
                        ...prev,
                        [value]: next[value],
                      }))
                    }
                    disabled={isLoading || sameRole}
                  />
                </div>
              </div>
            ))}
          </div>
          {/* 나머지 라인 — 적어도 되고 안 적어도 된다. 넘어가도 된다는 걸 분명히 적는다 */}
          {!sameRole && (
            <div className="rounded-lg bg-bg-tertiary/50 px-3 py-3">
              <p className="text-xs font-bold text-text-secondary">
                다른 라인 티어
                <span className="ml-1.5 font-medium text-text-muted">
                  선택 사항이에요. 안 적고 다음으로 넘어가도 돼요.
                </span>
              </p>
              <p className="mt-0.5 text-[11px] leading-5 text-text-muted">
                비워 둔 라인은 솔로랭크 티어로 표시되고, 등록한 뒤 계정
                수정에서도 넣을 수 있어요.
              </p>
              <div className="mt-2">
                <LineTierSelector
                  bare
                  roleLabel
                  roles={otherRoles}
                  value={laneTiers}
                  onChange={(next) =>
                    setEditedTiers((prev) => ({
                      ...prev,
                      ...Object.fromEntries(
                        otherRoles.map((r) => [r, next[r]]),
                      ),
                    }))
                  }
                  disabled={isLoading}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {(step === 3 || step === 4) && (
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Image
              src={getRoleIcon(championRole) || ""}
              alt=""
              width={20}
              height={20}
              unoptimized
            />
            <span className="text-sm font-bold text-text-primary">
              {step === 3 ? "주 라인" : "부 라인"} {ROLE_LABEL[championRole]}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums",
                championCount >= MIN_CHAMPIONS
                  ? "bg-accent-success/15 text-accent-success"
                  : "bg-accent-warning/15 text-accent-warning",
              )}
            >
              {Math.min(championCount, MIN_CHAMPIONS)}/{MIN_CHAMPIONS}
            </span>
          </div>
          {championsLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="animate-spin text-text-tertiary" />
            </div>
          ) : (
            <ChampionSelector
              // 단계가 바뀌면 검색어·탭을 처음으로
              key={championRole}
              allChampions={champions}
              selectedChampions={championsByRole[championRole]}
              onSelectionChange={(keys) =>
                setChampionsByRole((prev) => ({
                  ...prev,
                  [championRole]: keys,
                }))
              }
              maxSelection={5}
              minSelection={MIN_CHAMPIONS}
              autoFocus
              role={championRole}
              suggestedKeys={suggestedKeys}
              // 우리 사이트 기록이 아니라 방금 조회한 롤 계정의 라이엇 숙련도다 — 처음 온 사람도 롤을 했으면 나온다
              suggestedLabel="롤 숙련도 높은 챔피언"
              compact
            />
          )}
        </div>
      )}

      {/* 아래 줄 — 왼쪽에 남은 일, 오른쪽에 단추. 조건이 차면 「다음」에 불이 들어온다 */}
      <div className="flex items-center gap-3 pt-5">
        <p
          aria-live="polite"
          className={cn(
            "min-w-0 flex-1 text-xs font-semibold",
            ready ? "text-accent-success" : "text-text-muted",
          )}
        >
          {ready
            ? step === 4
              ? "다 골랐어요. 등록하면 바로 내전에 들어갈 수 있어요."
              : step === 1
                ? ""
                : "좋아요, 다음으로 넘어가요."
            : todo}
        </p>
        {step > 1 && (
          <Button variant="outline" onClick={handleGoBack} disabled={isLoading}>
            뒤로
          </Button>
        )}
        <Button variant="outline" onClick={handleClose} disabled={isLoading}>
          <X className="w-4 h-4 mr-2" />
          취소
        </Button>
        <Button
          onClick={handleNext}
          disabled={!ready || isLoading}
          // 조건이 차는 순간 한 번 튀고, 그 뒤로 은은하게 빛난다(globals.css nx-next-ready)
          className={cn(ready && !isLoading && "nx-next-ready")}
        >
          {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isCheckingRiotId ? "확인 중" : step === 4 ? "계정 등록" : "다음"}
        </Button>
      </div>
    </Modal>
  );
}

function InlineHelp({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-text-tertiary transition-colors hover:text-text-primary focus:outline-none focus:ring-2 focus:ring-accent-primary/40"
        aria-label={text}
        title={text}
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      <span className="pointer-events-none absolute left-1/2 top-6 z-20 hidden w-56 -translate-x-1/2 rounded-lg border border-bg-tertiary bg-bg-elevated px-3 py-2 text-xs leading-5 text-text-secondary shadow-xl group-hover:block group-focus-within:block">
        {text}
      </span>
    </span>
  );
}

/**
 * 열 때마다 새로 만든다 — 지난번 입력값·단계·오류가 남지 않게(useOpenCount key).
 * 닫을 때는 그대로 두어 닫힘 애니메이션이 산다.
 */
export function AddAccountModal(props: AddAccountModalProps) {
  const openCount = useOpenCount(props.isOpen);
  return <AddAccountModalInner key={openCount} {...props} />;
}
