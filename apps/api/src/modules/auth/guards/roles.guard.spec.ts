import "reflect-metadata";
import * as fs from "fs";
import * as path from "path";
import { ExecutionContext, ForbiddenException } from "@nestjs/common";
import { GUARDS_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { UserRole } from "@nexus/database";
import { RolesGuard } from "./roles.guard";
import { ROLES_KEY } from "../decorators/roles.decorator";

/** 요청 유저와 핸들러에 붙은 @Roles 를 흉내 낸 실행 문맥 */
function contextWith(roles: UserRole[] | undefined, userId = "u1") {
  const handler = () => undefined;
  class FakeController {}
  if (roles) Reflect.defineMetadata(ROLES_KEY, roles, handler);
  return {
    getHandler: () => handler,
    getClass: () => FakeController,
    switchToHttp: () => ({
      getRequest: () => ({ user: { sub: userId } }),
    }),
  } as unknown as ExecutionContext;
}

function guardFor(dbRole: UserRole) {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue({ role: dbRole }) },
  };
  return new RolesGuard(new Reflector(), prisma as any);
}

describe("RolesGuard", () => {
  it("@Roles 가 빠진 경로는 관리자여도 막는다 — 역할 지정을 잊으면 열리지 않고 닫힌다", async () => {
    await expect(
      guardFor(UserRole.ADMIN).canActivate(contextWith(undefined)),
    ).rejects.toThrow(ForbiddenException);
  });

  it("@Roles(ADMIN) 경로는 관리자를 통과시킨다", async () => {
    await expect(
      guardFor(UserRole.ADMIN).canActivate(contextWith([UserRole.ADMIN])),
    ).resolves.toBe(true);
  });

  it("@Roles(ADMIN) 경로는 중재자를 막는다", async () => {
    await expect(
      guardFor(UserRole.MODERATOR).canActivate(contextWith([UserRole.ADMIN])),
    ).rejects.toThrow(ForbiddenException);
  });

  it("@Roles(MODERATOR) 경로는 관리자도 통과한다 (관리자가 중재자 권한을 포함)", async () => {
    await expect(
      guardFor(UserRole.ADMIN).canActivate(contextWith([UserRole.MODERATOR])),
    ).resolves.toBe(true);
  });
});

/** src 아래 모든 *.controller.ts 경로 */
function controllerFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return controllerFiles(full);
    return e.name.endsWith(".controller.ts") ? [full] : [];
  });
}

describe("RolesGuard 를 건 경로는 모두 @Roles 가 있다", () => {
  it("실제 데코레이터 메타데이터로 전 컨트롤러를 확인한다", () => {
    const srcRoot = path.resolve(__dirname, "../../..");
    const guarded: string[] = [];
    const missing: string[] = [];

    for (const file of controllerFiles(srcRoot)) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(file);
      for (const exported of Object.values(mod)) {
        if (typeof exported !== "function") continue;
        if (!Reflect.hasMetadata(PATH_METADATA, exported)) continue; // 컨트롤러만
        const classGuards: unknown[] =
          Reflect.getMetadata(GUARDS_METADATA, exported) ?? [];
        const classRoles = Reflect.getMetadata(ROLES_KEY, exported);
        const proto = (exported as any).prototype;
        for (const name of Object.getOwnPropertyNames(proto)) {
          const handler = proto[name];
          if (name === "constructor" || typeof handler !== "function") continue;
          if (!Reflect.hasMetadata(PATH_METADATA, handler)) continue; // 라우트만
          const guards: unknown[] = [
            ...classGuards,
            ...(Reflect.getMetadata(GUARDS_METADATA, handler) ?? []),
          ];
          if (!guards.includes(RolesGuard)) continue;
          const route = `${(exported as any).name}.${name}`;
          guarded.push(route);
          if (!Reflect.getMetadata(ROLES_KEY, handler) && !classRoles) {
            missing.push(route);
          }
        }
      }
    }

    // 검사가 실제로 라우트를 훑었는지(0개면 검사 자체가 고장)
    expect(guarded.length).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });
});
