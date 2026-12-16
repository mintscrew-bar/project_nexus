"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { roomApi } from "@/lib/api-client";
import {
  LineTierSelector,
  toLineTierMap,
  toLineTierPayload,
  type LineTierMap,
} from "@/components/domain/LineTierSelector";

/**
 * 방장(인증 스트리머)이 참가자 한 명의 라인별 티어를 조정하는 창 (2026-12-16).
 * 여기서 정한 값은 이 방장이 연 방에서만 쓰인다 — 그 사람의 프로필이나 다른 사람의 방에는 영향이 없다.
 * 비워 둔 라인은 본인이 적은 값(없으면 솔로랭크 티어)을 그대로 쓴다. 전부 비우고 저장하면 조정이 지워진다.
 */
export function HostTierAdjustModal({
  roomId,
  target,
  onClose,
  onError,
}: {
  roomId: string;
  target: { userId: string; username: string } | null;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const { data, isPending } = useQuery({
    queryKey: ["room", roomId, "tier-adjustments"],
    queryFn: () => roomApi.getTierAdjustments(roomId),
    enabled: !!target,
    staleTime: 0,
  });

  return (
    <Modal
      isOpen={!!target}
      onClose={onClose}
      title={target ? `${target.username} 티어 조정` : "티어 조정"}
      size="md"
    >
      {target &&
        (isPending ? (
          <div className="flex justify-center py-10">
            <Loader2 className="animate-spin text-text-tertiary" />
          </div>
        ) : (
          // 대상이 바뀌거나 값을 새로 받으면 입력 칸을 처음부터 다시 만든다
          <AdjustForm
            key={target.userId}
            roomId={roomId}
            targetUserId={target.userId}
            initial={toLineTierMap(
              Object.entries(data?.[target.userId] ?? {}).map(([role, t]) => ({
                role,
                tier: t?.tier ?? "",
                rank: t?.rank ?? undefined,
                lp: t?.lp ?? undefined,
              })),
            )}
            onClose={onClose}
            onError={onError}
          />
        ))}
    </Modal>
  );
}

function AdjustForm({
  roomId,
  targetUserId,
  initial,
  onClose,
  onError,
}: {
  roomId: string;
  targetUserId: string;
  initial: LineTierMap;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const [value, setValue] = useState<LineTierMap>(initial);
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  const save = async () => {
    setSaving(true);
    try {
      // 저장하면 서버가 방 전체에 새 방 정보를 보낸다 — 로비의 티어와 점수가 바로 바뀐다
      await roomApi.setTierAdjustment(
        roomId,
        targetUserId,
        toLineTierPayload(value),
      );
      // 이 사람의 프로필 카드도 새 값으로 다시 받게 한다
      queryClient.invalidateQueries({
        queryKey: ["hoverProfile", targetUserId],
      });
      onClose();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      onError(typeof msg === "string" ? msg : "티어 조정을 저장하지 못했어요.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <p className="text-sm leading-6 text-text-secondary">
        내가 연 방에서만 이 티어로 보이고 팀 나누기에도 이 값이 쓰여요. 이
        사람의 프로필이나 다른 사람의 방에는 영향이 없어요.
      </p>
      <p className="mt-1 text-xs leading-5 text-text-muted">
        비워 둔 라인은 본인이 적은 값을 그대로 써요. 전부 비우고 저장하면 조정이
        지워져요.
      </p>
      <div className="mt-4">
        <LineTierSelector
          bare
          roleLabel
          value={value}
          onChange={setValue}
          disabled={saving}
        />
      </div>
      <div className="flex justify-end gap-3 pt-5">
        <Button variant="outline" onClick={onClose} disabled={saving}>
          취소
        </Button>
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          저장
        </Button>
      </div>
    </div>
  );
}
