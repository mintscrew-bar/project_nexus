import { Injectable, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import {
  Prisma,
  PrismaClient,
  SENSITIVE_FIELD_OMIT,
  createPrismaAdapter,
} from "@nexus/database";

// 전역 omit 을 타입에도 반영한다. 이렇게 해야 빠진 칼럼(user.password 등)을 읽는 코드가
// 런타임에 undefined 를 받는 대신 컴파일에서 걸린다.
type NexusClientOptions = {
  adapter: ReturnType<typeof createPrismaAdapter>;
  omit: typeof SENSITIVE_FIELD_OMIT;
  log: Prisma.LogLevel[];
};

/** 민감 칼럼이 기본 제외된 클라이언트 타입. 헬퍼 함수의 매개변수 타입으로 쓴다. */
export type NexusPrismaClient = PrismaClient<
  never,
  typeof SENSITIVE_FIELD_OMIT
>;
/** `$transaction(async (tx) => …)` 콜백이 받는 클라이언트 타입. */
export type NexusTransactionClient = Omit<
  NexusPrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends"
>;

@Injectable()
export class PrismaService
  extends PrismaClient<NexusClientOptions>
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({
      // Prisma 7 은 드라이버 어댑터가 필수다. 풀 크기·대기 시간은 createPrismaAdapter 가
      // Prisma 6 기본값에 맞춰 둔다(@nexus/database 참고).
      adapter: createPrismaAdapter(),
      // 비밀번호 해시·토큰 해시 같은 칼럼은 명시적으로 요청할 때만 읽힌다
      omit: SENSITIVE_FIELD_OMIT,
      log:
        process.env.NODE_ENV === "development"
          ? ["query", "info", "warn", "error"]
          : ["error"],
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  async cleanDatabase() {
    if (process.env.NODE_ENV === "production") {
      throw new Error("cleanDatabase is not allowed in production");
    }

    const models = Reflect.ownKeys(this).filter(
      (key) =>
        typeof key === "string" && !key.startsWith("_") && !key.startsWith("$"),
    );

    return Promise.all(
      models.map((modelKey) => {
        const model = this[modelKey as keyof this];
        if (model && typeof (model as any).deleteMany === "function") {
          return (model as any).deleteMany();
        }
        return Promise.resolve();
      }),
    );
  }
}
