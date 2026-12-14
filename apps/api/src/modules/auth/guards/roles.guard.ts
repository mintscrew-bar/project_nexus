import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { UserRole } from "@nexus/database";
import { ROLES_KEY } from "../decorators/roles.decorator";
import { PrismaService } from "../../prisma/prisma.service";

// ADMIN은 MODERATOR 권한을 포함함.
const ROLE_HIERARCHY: Record<string, UserRole[]> = {
  [UserRole.ADMIN]: [UserRole.ADMIN, UserRole.MODERATOR, UserRole.USER],
  [UserRole.MODERATOR]: [UserRole.MODERATOR, UserRole.USER],
  [UserRole.USER]: [UserRole.USER],
};

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    // RolesGuard 를 걸었는데 @Roles 가 없으면 막는다. 예전엔 통과시켜서, 새 관리 경로에
    // @Roles 를 빠뜨리면 로그인한 누구에게나 열렸다. 잊었을 때 닫히는 쪽이 안전하다.
    // (2026-12 기준 빠진 경로는 없다 — roles.guard.spec 이 전 컨트롤러 메타데이터로 확인)
    if (!requiredRoles || requiredRoles.length === 0) {
      throw new ForbiddenException(
        "이 경로에 필요한 권한이 지정되지 않았습니다.",
      );
    }

    const request = context.switchToHttp().getRequest();
    const userId = request.user?.sub || request.user?.id;

    if (!userId) {
      throw new ForbiddenException("User not authenticated");
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });

    if (!user) {
      throw new ForbiddenException("User not found");
    }

    const effectiveRoles = ROLE_HIERARCHY[user.role] || [user.role];
    const hasRole = requiredRoles.some((role) => effectiveRoles.includes(role));

    if (!hasRole) {
      throw new ForbiddenException(
        `Access denied. Required roles: ${requiredRoles.join(", ")}`,
      );
    }

    return true;
  }
}
