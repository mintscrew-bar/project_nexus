import { DiscordBotService } from "./discord-bot.service";

/**
 * 봇 이벤트 처리 중 난 예외가 프로세스 밖으로 새지 않는다 (2026-12 전수 점검 H6).
 *
 * discord.js 클라이언트는 비동기 리스너의 거부를 "error" 이벤트로 다시 내보내고,
 * "error" 리스너가 없으면 잡히지 않은 예외가 된다. 예전에는 버튼·모달 처리에
 * try/catch 가 없었고, 명령어의 catch 는 이미 응답한 인터랙션에 reply 를 다시 불러
 * 그 자체가 예외를 던졌다.
 */
describe("DiscordBotService 이벤트 예외 격리", () => {
  const config = { get: jest.fn(() => "") };
  const noop = {} as any;

  let service: DiscordBotService;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    service = new DiscordBotService(config as any, noop, noop, noop, noop);
  });
  afterEach(() => {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  /** 버튼 인터랙션 흉내 — 필요한 판별 함수와 응답 함수만 둔다 */
  const buttonInteraction = (overrides: Record<string, unknown> = {}) => ({
    customId: "nexus_verify_start_button",
    isButton: () => true,
    isChannelSelectMenu: () => false,
    isRoleSelectMenu: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => false,
    isRepliable: () => true,
    deferred: false,
    replied: false,
    reply: jest.fn().mockResolvedValue(undefined),
    followUp: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  });

  it("버튼 처리에서 난 예외를 삼키고 실패를 안내한다", async () => {
    jest
      .spyOn(service as any, "handleVerifyButton")
      .mockRejectedValue(new Error("DB 연결 끊김"));
    const interaction = buttonInteraction();

    await expect(
      (service as any).handleInteraction(interaction),
    ).resolves.toBeUndefined();
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ ephemeral: true }),
    );
  });

  it("이미 응답한 인터랙션에는 reply 대신 followUp 으로 안내한다", async () => {
    jest
      .spyOn(service as any, "handleVerifyButton")
      .mockRejectedValue(new Error("역할 지급 실패"));
    const interaction = buttonInteraction({ deferred: true });

    await (service as any).handleInteraction(interaction);

    expect(interaction.reply).not.toHaveBeenCalled();
    expect(interaction.followUp).toHaveBeenCalledTimes(1);
  });

  it("실패 안내 전송까지 실패해도 다시 던지지 않는다", async () => {
    jest
      .spyOn(service as any, "handleVerifyButton")
      .mockRejectedValue(new Error("처리 실패"));
    const interaction = buttonInteraction({
      reply: jest.fn().mockRejectedValue(new Error("Unknown interaction")),
    });

    await expect(
      (service as any).handleInteraction(interaction),
    ).resolves.toBeUndefined();
  });

  it("명령어가 defer 한 뒤 실패해도 예외가 밖으로 나가지 않는다", async () => {
    // 예전 catch 는 여기서 interaction.reply 를 불러 InteractionAlreadyReplied 를 던졌다
    jest
      .spyOn(service as any, "handleVerifyCommand")
      .mockImplementation(async (i: any) => {
        i.deferred = true;
        throw new Error("멤버 조회 실패");
      });
    const interaction = buttonInteraction({
      isButton: () => false,
      isChatInputCommand: () => true,
      commandName: "nexus",
      options: { getSubcommand: () => "verify" },
      reply: jest
        .fn()
        .mockRejectedValue(new Error("InteractionAlreadyReplied")),
    });

    await expect(
      (service as any).handleInteraction(interaction),
    ).resolves.toBeUndefined();
    expect(interaction.followUp).toHaveBeenCalledTimes(1);
    expect(interaction.reply).not.toHaveBeenCalled();
  });

  it("등록한 리스너는 어떤 이벤트에서도 거부되지 않고, error 리스너가 달려 있다", async () => {
    const client = (service as any).client;
    (service as any).setupEventHandlers();

    // "error" 리스너가 없으면 클라이언트 오류 하나가 프로세스를 내린다
    expect(client.listenerCount("error")).toBeGreaterThan(0);

    jest
      .spyOn(service as any, "handleGuildMemberAdd")
      .mockRejectedValue(new Error("역할 지급 실패"));
    jest
      .spyOn(service as any, "handleInteraction")
      .mockRejectedValue(new Error("예상 못 한 실패"));

    for (const eventName of ["guildMemberAdd", "interactionCreate"]) {
      for (const listener of client.listeners(eventName)) {
        await expect(listener({})).resolves.toBeUndefined();
      }
    }
    client.removeAllListeners();
  });
});
