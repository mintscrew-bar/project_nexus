import { readFileSync, statSync } from "fs";
import { join } from "path";

/**
 * 운영 cron 의 구성 (2026-12 전수 점검 O-M9, O-M12).
 *
 * cron 은 F1 의 운영 클론에 있는 스크립트를 실행하고, 배포가 `scripts/ops/*` 를
 * "저장소에 적힌 실행 비트 그대로" 옮긴다. 그래서 스크립트가 저장소에 없거나 실행 비트가
 * 빠진 채로 crontab 줄만 추가되면, 아무 알림 없이 영영 돌지 않는다(cron 은 실패를 알리지 않는다).
 * F1 을 실행해 볼 수 없으므로 그 짝이 맞는지를 파일로 지킨다.
 */
const ROOT = join(__dirname, "../../../..");
const OPS = join(ROOT, "scripts/ops");
const installer = readFileSync(join(OPS, "install-cron.sh"), "utf8");

/** crontab 블록의 줄에서 "분 시 일 월 요일"과 스크립트 이름을 뽑는다 */
const entries = [
  ...installer.matchAll(/^(\S+ \S+ \S+ \S+ \S+) \$OPS\/([\w.-]+)\s+>>/gm),
].map((m) => ({ schedule: m[1], script: m[2] }));

describe("운영 cron", () => {
  it("등록하는 스크립트를 전부 읽어 냈다", () => {
    expect(entries.map((e) => e.script).sort()).toEqual([
      "container-health-alert.sh",
      "disk-alert.sh",
      "dns-alert.sh",
      "nexus-backup.sh",
      "nexus-cleanup.sh",
      "restore-drill.sh",
    ]);
  });

  it.each(entries)("$script 는 저장소에 실행 파일로 있다", ({ script }) => {
    const mode = statSync(join(OPS, script)).mode;
    // 소유자 실행 비트 — 배포가 이 값을 그대로 운영 클론에 옮긴다
    expect(mode & 0o100).toBe(0o100);
  });

  it("복구 리허설은 백업(03:30)과 정리(04:00)가 끝난 뒤에 돈다", () => {
    const at = (script: string) => {
      const [minute, hour] = entries
        .find((e) => e.script === script)!
        .schedule.split(" ");
      return Number(hour) * 60 + Number(minute);
    };
    expect(at("restore-drill.sh")).toBeGreaterThan(at("nexus-cleanup.sh"));
    expect(at("nexus-cleanup.sh")).toBeGreaterThan(at("nexus-backup.sh"));
  });

  it("컨테이너 상태 경고는 알리기만 한다 — 컨테이너를 재시작하거나 멈추지 않는다", () => {
    const script = readFileSync(join(OPS, "container-health-alert.sh"), "utf8");
    // 주석을 뺀 실행 줄에 상태를 바꾸는 docker 명령이 없어야 한다
    const code = script
      .split("\n")
      .filter((line) => !line.trim().startsWith("#"))
      .join("\n");
    expect(code).not.toMatch(/docker\s+(restart|stop|start|kill|rm|compose)\b/);
  });

  it("복구 리허설은 운영 DB 를 건드리는 명령을 직접 쓰지 않는다 — 검증 스크립트에 맡긴다", () => {
    const script = readFileSync(join(OPS, "restore-drill.sh"), "utf8");
    expect(script).toContain("verify-backup-restore.sh");
    expect(script).not.toMatch(/\bpsql\b|\bpg_restore\b|docker\s+exec/);
  });

  it("smartd 가 부르는 스크립트도 실행 파일이다", () => {
    expect(statSync(join(OPS, "smartd-notify.sh")).mode & 0o100).toBe(0o100);
  });
});
