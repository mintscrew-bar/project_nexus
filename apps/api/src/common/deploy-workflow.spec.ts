import { execFileSync } from "child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

/**
 * 배포 워크플로의 안전장치 (2026-12 전수 점검 O-M5, O-M6).
 * 워크플로는 실행해 볼 수 없으므로, 고친 구성이 조용히 되돌아가지 않게 파일로 지킨다.
 * 스크립트의 판단(순서 확인)은 임시 git 저장소로 실제로 돌려 본다.
 */
const ROOT = join(__dirname, "../../../..");
const workflow = readFileSync(
  join(ROOT, ".github/workflows/deploy.yml"),
  "utf8",
);

/** `- name: X` 부터 다음 단계 전까지 */
function step(name: string): string {
  const start = workflow.indexOf(`      - name: ${name}\n`);
  expect(start).toBeGreaterThan(-1);
  const next = workflow.indexOf("\n      - name: ", start + 1);
  return workflow.slice(start, next === -1 ? undefined : next);
}
const position = (name: string) => workflow.indexOf(`      - name: ${name}\n`);

describe("배포 워크플로", () => {
  it("순서 확인은 env 파일을 새로 쓰기 전에 돈다 — 직전 SHA 를 거기서 읽는다", () => {
    expect(position("배포 순서 확인")).toBeGreaterThan(
      position("코드 체크아웃"),
    );
    expect(position("배포 순서 확인")).toBeLessThan(
      position("운영 클론 동기화"),
    );
    expect(position("배포 순서 확인")).toBeLessThan(
      position(".env.production 생성"),
    );
  });

  it.each([
    "운영 클론 동기화",
    "디스크 여유 체크 (배포 전 게이트)",
    ".env.production 생성",
    "nexus-ops.env 생성",
    "GHCR 로그인",
    "최신 이미지 pull",
    "단계별 롤아웃",
  ])("더 새 커밋이 배포돼 있으면 '%s' 를 건너뛴다", (name) => {
    expect(step(name)).toContain("if: steps.order.outputs.proceed == 'true'");
  });

  it("롤아웃이 실패·취소되면 직전 버전으로 되돌린다", () => {
    const rollback = step("직전 버전으로 되돌리기");
    expect(rollback).toContain("failure() || cancelled()");
    expect(rollback).toContain("steps.rollout.outcome");
    expect(rollback).toContain("steps.order.outputs.prev_tag != ''");
    expect(rollback).toContain("scripts/deploy/rollback.sh");
    expect(position("직전 버전으로 되돌리기")).toBeGreaterThan(
      position("단계별 롤아웃"),
    );
    // 알림이 되돌리기 결과를 알 수 있게 그 뒤에 온다
    expect(position("실패 알림 (Discord)")).toBeGreaterThan(
      position("직전 버전으로 되돌리기"),
    );
    expect(step("실패 알림 (Discord)")).toContain("ROLLBACK_OUTCOME");
  });

  it("실패한 배포는 이미지를 지우지 않는다 — 되돌릴 이미지가 거기 있다", () => {
    const cleanup = step("미사용 리소스 정리");
    const prune = cleanup.indexOf("docker image prune -a -f");
    const guard = cleanup.indexOf('if [ "$JOB_STATUS" = "success" ]; then');
    const otherwise = cleanup.indexOf("          else\n");
    expect(guard).toBeGreaterThan(-1);
    expect(prune).toBeGreaterThan(guard);
    expect(prune).toBeLessThan(otherwise);
    expect(cleanup.match(/docker image prune/g)).toHaveLength(1);
  });
});

describe("배포 순서 확인 스크립트", () => {
  const script = join(ROOT, "scripts/deploy/deploy-order.sh");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

  /** 커밋 3개(a → b → c)짜리 저장소 */
  function makeRepo() {
    const dir = mkdtempSync(join(tmpdir(), "deploy-order-"));
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.email", "test@example.com");
    git(dir, "config", "user.name", "test");
    const shas: string[] = [];
    for (const name of ["a", "b", "c"]) {
      writeFileSync(join(dir, "file"), name);
      git(dir, "add", "file");
      git(dir, "commit", "-q", "-m", name);
      shas.push(git(dir, "rev-parse", "HEAD"));
    }
    return { dir, a: shas[0], b: shas[1], c: shas[2] };
  }

  function run(dir: string, sha: string, envLines: string[] | null) {
    const envFile = join(dir, "env.production");
    if (envLines) writeFileSync(envFile, envLines.join("\n") + "\n");
    const out = execFileSync("bash", [script, sha, envFile], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return Object.fromEntries(
      out
        .trim()
        .split("\n")
        .map((line) => line.split("=") as [string, string]),
    );
  }

  it("이미 더 새 커밋이 배포돼 있으면 건너뛴다", () => {
    const { dir, a, b, c } = makeRepo();
    expect(run(dir, a, [`IMAGE_TAG=${b}`])).toEqual({
      prev_tag: b,
      proceed: "false",
    });
    expect(run(dir, a, ["X=1", `IMAGE_TAG=${c}`, "Y=2"]).proceed).toBe("false");
  });

  it("더 새 커밋·같은 커밋은 배포한다", () => {
    const { dir, a, b } = makeRepo();
    expect(run(dir, b, [`IMAGE_TAG=${a}`])).toEqual({
      prev_tag: a,
      proceed: "true",
    });
    expect(run(dir, b, [`IMAGE_TAG=${b}`]).proceed).toBe("true");
  });

  it("판단할 수 없으면 배포한다 — 기록 없음·SHA 아님·없는 커밋", () => {
    const { dir, b } = makeRepo();
    expect(run(dir, b, ["IMAGE_TAG=latest"])).toEqual({
      prev_tag: "",
      proceed: "true",
    });
    expect(run(dir, b, ["OTHER=1"]).proceed).toBe("true");
    expect(run(dir, b, [`IMAGE_TAG=${"a".repeat(40)}`]).proceed).toBe("true");
  });
});
