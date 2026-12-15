import { MessageFlags } from "discord.js";
import { DiscordBotService } from "./discord-bot.service";
import { RETIRED_GAME_NOTICE } from "./bot-command-format";

describe("DiscordBotService room notification", () => {
  const config = {
    get: jest.fn((key: string) =>
      key === "APP_URL" ? "https://labs-nexus.com" : "",
    ),
  };
  const prisma = {
    room: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const eventEmitter = { emit: jest.fn() };
  const redis = {
    get: jest.fn(),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };
  const emojiService = {
    ensureRecruitEmojis: jest.fn().mockResolvedValue({}),
  };

  let service: DiscordBotService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DiscordBotService(
      config as any,
      prisma as any,
      eventEmitter as any,
      redis as any,
      emojiService as any,
    );
  });

  /** V2 컨테이너에서 텍스트 조각만 순서대로 뽑는다 */
  const textOf = (container: any): string[] => {
    const out: string[] = [];
    const walk = (component: any) => {
      if (component.type === 10) out.push(component.content); // TextDisplay
      for (const child of component.components ?? []) walk(child);
      if (component.accessory) walk(component.accessory);
    };
    walk(container);
    return out;
  };

  /** V2 컨테이너 안의 모든 버튼 */
  const buttonsOf = (container: any): Array<{ label: string; url: string }> => {
    const out: Array<{ label: string; url: string }> = [];
    const walk = (component: any) => {
      if (component.type === 2) out.push(component); // Button
      for (const child of component.components ?? []) walk(child);
      if (component.accessory) walk(component.accessory);
    };
    walk(container);
    return out;
  };

  it("컨테이너 안에 참가 버튼과 참가자 명단을 담는다", () => {
    const payload = service.buildRoomRecruitMessage(
      "room-1",
      "금요일 내전",
      "host",
      10,
      "SNAKE_DRAFT",
      false,
      ["host", "player"],
      { guildId: "guild-1", channelId: "voice-1" },
    );

    // V2 메시지는 전용 플래그가 없으면 Discord 가 거부한다.
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);

    const container = payload.components[0].toJSON() as any;
    const text = textOf(container).join("\n");

    expect(text).toContain("## 금요일 내전");
    expect(text).toContain("스네이크 드래프트");
    expect(text).toContain("방장 **host**");
    expect(text).toContain("**2** / 10");
    expect(text).toContain("8자리 남음");
    expect(text).toContain("host");
    expect(text).toContain("player");

    // 버튼이 컨테이너 바깥이 아니라 안에 있어야 한다 (클래식 임베드와의 차이)
    const buttons = buttonsOf(container);
    expect(buttons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: "음성채널 참가",
          url: "https://discord.com/channels/guild-1/voice-1",
        }),
        expect.objectContaining({
          label: "룸 참가",
          url: "https://labs-nexus.com/lol/tournaments/room-1/lobby",
        }),
      ]),
    );
    // "룸 참가"는 헤더 액세서리 하나뿐이어야 한다 (하단 중복 금지)
    expect(buttons.filter((b) => b.label === "룸 참가")).toHaveLength(1);
  });

  it("커스텀 이모지가 있으면 게이지와 모드 아이콘에 사용한다", () => {
    const payload = service.buildRoomRecruitMessage(
      "room-1",
      "내전",
      "host",
      10,
      "AUCTION",
      false,
      ["host", "player"],
      undefined,
      {
        nx_pip_on: "<:nx_pip_on:111>",
        nx_pip_off: "<:nx_pip_off:222>",
        nx_mode_auction: "<:nx_mode_auction:333>",
      },
    );

    const text = textOf(payload.components[0].toJSON() as any).join("\n");
    expect(text).toContain("<:nx_mode_auction:333>");
    // 2/10 → 눈금 2칸이 켜지고 8칸이 꺼진다
    expect(text.match(/<:nx_pip_on:111>/g)).toHaveLength(2);
    expect(text.match(/<:nx_pip_off:222>/g)).toHaveLength(8);
  });

  it("이모지가 있으면 Link 버튼에 아이콘을 붙인다", () => {
    const payload = service.buildRoomRecruitMessage(
      "room-1",
      "내전",
      "host",
      10,
      "AUCTION",
      false,
      ["host"],
      { guildId: "guild-1", channelId: "voice-1" },
      {
        nx_btn_join: "<:nx_btn_join:777>",
        nx_btn_voice: "<:nx_btn_voice:888>",
      },
    );

    const buttons = buttonsOf(payload.components[0].toJSON() as any) as any[];
    const join = buttons.find((b) => b.label === "룸 참가");
    const voice = buttons.find((b) => b.label === "음성채널 참가");
    expect(join.emoji).toEqual({ id: "777", name: "nx_btn_join" });
    expect(voice.emoji).toEqual({ id: "888", name: "nx_btn_voice" });
  });

  it("이모지가 없으면 버튼은 라벨만 남는다", () => {
    const payload = service.buildRoomRecruitMessage(
      "room-1",
      "내전",
      "host",
      10,
      "AUCTION",
      false,
      ["host"],
      { guildId: "guild-1", channelId: "voice-1" },
    );

    const buttons = buttonsOf(payload.components[0].toJSON() as any) as any[];
    expect(buttons.every((b) => b.emoji === undefined)).toBe(true);
  });

  it("이모지가 없으면 유니코드 게이지로 폴백한다", () => {
    const payload = service.buildRoomRecruitMessage(
      "room-1",
      "내전",
      "host",
      10,
      "AUCTION",
      false,
      ["host"],
    );

    const text = textOf(payload.components[0].toJSON() as any).join("\n");
    expect(text).toMatch(/[▰▱]{10}/);
  });

  it("정원이 차면 액센트 색을 바꾸고 모집 완료로 표시한다", () => {
    const payload = service.buildRoomRecruitMessage(
      "room-1",
      "내전",
      "host",
      2,
      "AUCTION",
      false,
      ["a", "b"],
    );

    const container = payload.components[0].toJSON() as any;
    expect(container.accent_color).toBe(0x22c55e);
    expect(textOf(container).join("\n")).toContain("모집 완료");
  });

  it("비공개 방은 제목에 자물쇠를 붙인다", () => {
    const payload = service.buildRoomRecruitMessage(
      "room-1",
      "비밀 내전",
      "host",
      10,
      "AUCTION",
      true,
      [],
    );

    const text = textOf(payload.components[0].toJSON() as any).join("\n");
    expect(text).toContain("## 🔒 비밀 내전");
    expect(text).toContain("아직 참가자가 없습니다");
  });

  it("대규모 방은 세로 목록 대신 흐름 텍스트로 접는다", () => {
    const participants = Array.from({ length: 40 }, (_, i) => `참가자${i + 1}`);
    const payload = service.buildRoomRecruitMessage(
      "room-40",
      "40명 내전",
      "host",
      40,
      "AUTO_BALANCE",
      false,
      participants,
    );

    const text = textOf(payload.components[0].toJSON() as any).join("\n");
    expect(text).toContain("**참가자** 40명");
    expect(text).toContain("참가자1 · 참가자2");
    expect(text).toContain("참가자40");
    // 40줄짜리 세로 목록이 되면 안 된다
    expect(text.split("\n").length).toBeLessThan(15);
  });

  it("재시작 뒤 Redis에서 메시지 참조를 복구해 참가자를 갱신한다", async () => {
    redis.get.mockResolvedValueOnce(
      JSON.stringify({
        guildId: "guild-1",
        channelId: "text-1",
        messageId: "message-1",
        roomName: "금요일 내전",
        hostName: "host",
        maxPlayers: 10,
        teamMode: "SNAKE_DRAFT",
        isPrivate: false,
        voiceChannelId: "voice-1",
      }),
    );
    prisma.room.findUnique.mockResolvedValueOnce({
      name: "금요일 내전",
      status: "WAITING",
      maxParticipants: 10,
      teamMode: "SNAKE_DRAFT",
      isPrivate: false,
      host: { username: "host" },
      participants: [
        { user: { username: "host" } },
        { user: { username: "player" } },
      ],
      discordChannels: [{ channelId: "voice-1" }],
    });

    const edit = jest.fn().mockResolvedValue(undefined);
    const fetchMessage = jest.fn().mockResolvedValue({ edit });
    const channel = {
      isTextBased: () => true,
      messages: { fetch: fetchMessage },
    };
    (service as any).client = {
      guilds: {
        fetch: jest.fn().mockResolvedValue({
          channels: { fetch: jest.fn().mockResolvedValue(channel) },
        }),
      },
    };

    await service.updateRoomNotification("room-1");

    expect(redis.get).toHaveBeenCalledWith("discord:room-notification:room-1");
    expect(fetchMessage).toHaveBeenCalledWith("message-1");
    expect(edit).toHaveBeenCalledTimes(1);

    const payload = edit.mock.calls[0][0];
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    const text = textOf(payload.components[0].toJSON() as any).join("\n");
    expect(text).toContain("**2** / 10");
    expect(text).toContain("player");
  });
});

describe("DiscordBotService 공지 채널 지정", () => {
  const config = { get: jest.fn().mockReturnValue("") };
  const eventEmitter = { emit: jest.fn() };
  const redis = { get: jest.fn(), set: jest.fn(), del: jest.fn() };
  const emojiService = { ensureRecruitEmojis: jest.fn() };

  function build(opts: { canPost: boolean; link: { status: string } | null }) {
    const prisma = {
      discordGuildLink: {
        findUnique: jest.fn().mockResolvedValue(opts.link),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const service = new DiscordBotService(
      config as any,
      prisma as any,
      eventEmitter as any,
      redis as any,
      emojiService as any,
    );
    const guild = {
      id: "guild-1",
      members: { me: {}, fetchMe: jest.fn() },
    };
    const channel = {
      id: "channel-1",
      permissionsFor: () => ({ has: () => opts.canPost }),
    };
    return { service, prisma, guild, channel };
  }

  it("봇이 글을 못 쓰는 채널은 저장하지 않는다", async () => {
    // 지정만 되고 실제로는 공지가 안 나가는 상태를 만들지 않는다.
    const { service, prisma, guild, channel } = build({
      canPost: false,
      link: { status: "ACTIVE" },
    });

    const message = await (service as any).applyAnnounceChannel(guild, channel);

    expect(message).toContain("권한이 없습니다");
    expect(prisma.discordGuildLink.update).not.toHaveBeenCalled();
  });

  it("연동되지 않은 서버는 저장하지 않는다", async () => {
    const { service, prisma, guild, channel } = build({
      canPost: true,
      link: null,
    });

    const message = await (service as any).applyAnnounceChannel(guild, channel);

    expect(message).toContain("연동되지 않았습니다");
    expect(prisma.discordGuildLink.update).not.toHaveBeenCalled();
  });

  it("권한과 연동이 모두 확인되면 저장한다", async () => {
    const { service, prisma, guild, channel } = build({
      canPost: true,
      link: { status: "ACTIVE" },
    });

    const message = await (service as any).applyAnnounceChannel(guild, channel);

    expect(prisma.discordGuildLink.update).toHaveBeenCalledWith({
      where: { guildId: "guild-1" },
      data: { announceChannelId: "channel-1" },
    });
    expect(message).toContain("지정했습니다");
  });

  it("아직 ACTIVE가 아니면 공지가 나가지 않는다고 알린다", async () => {
    const { service, guild, channel } = build({
      canPost: true,
      link: { status: "PENDING" },
    });

    const message = await (service as any).applyAnnounceChannel(guild, channel);

    expect(message).toContain("활성화");
  });

  it("안내 메시지에 이 채널로 지정 버튼이 포함된다", () => {
    const { service } = build({ canPost: true, link: { status: "ACTIVE" } });

    const notice = service.buildAnnounceSetupNotice();

    expect(notice.content).toContain("공지 채널을 지정해주세요");
    expect(notice.components).toHaveLength(1);
    expect(JSON.stringify(notice.components[0].toJSON())).toContain(
      "nexus_set_announce_here_button",
    );
  });
});

describe("DiscordBotService 모집 공지 — 참가 버튼과 역할 멘션", () => {
  const config = {
    get: jest.fn((key: string) =>
      key === "APP_URL" ? "https://labs-nexus.com" : "",
    ),
  };
  const eventEmitter = { emit: jest.fn() };
  const redis = { get: jest.fn(), set: jest.fn(), del: jest.fn() };
  const emojiService = { ensureRecruitEmojis: jest.fn() };

  function makeService(prisma: any = {}) {
    return new DiscordBotService(
      config as any,
      prisma as any,
      eventEmitter as any,
      redis as any,
      emojiService as any,
    );
  }

  function render(
    service: DiscordBotService,
    opts: { participants: string[]; max: number; roleId?: string | null },
  ) {
    const payload = service.buildRoomRecruitMessage(
      "room-1",
      "테스트 내전",
      "방장",
      opts.max,
      "AUCTION",
      false,
      opts.participants,
      undefined,
      {},
      opts.roleId,
    );
    return { payload, json: JSON.stringify(payload.components[0].toJSON()) };
  }

  describe("참가하기 버튼", () => {
    it("자리가 남으면 참가 버튼이 붙는다", () => {
      const { json } = render(makeService(), {
        participants: ["a", "b"],
        max: 10,
      });
      expect(json).toContain("nexus_join_room:room-1");
    });

    it("정원이 차면 참가 버튼을 빼서 헛클릭을 막는다", () => {
      const { json } = render(makeService(), {
        participants: Array.from({ length: 10 }, (_, i) => `p${i}`),
        max: 10,
      });
      expect(json).not.toContain("nexus_join_room:");
    });
  });

  describe("역할 멘션", () => {
    it("역할이 지정되면 멘션하고 allowedMentions로 허용한다", () => {
      const { payload, json } = render(makeService(), {
        participants: ["a"],
        max: 10,
        roleId: "role-9",
      });
      expect(json).toContain("<@&role-9>");
      expect(payload.allowedMentions).toEqual({ roles: ["role-9"] });
    });

    it("역할 미지정이면 아무도 멘션하지 않는다", () => {
      const { payload } = render(makeService(), {
        participants: ["a"],
        max: 10,
      });
      expect(payload.allowedMentions).toEqual({ roles: [] });
    });

    it("정원이 찬 뒤에는 멘션하지 않는다", () => {
      // 참가할 수 없는 상태에서 오는 알림은 소음일 뿐이다.
      const { payload, json } = render(makeService(), {
        participants: Array.from({ length: 10 }, (_, i) => `p${i}`),
        max: 10,
        roleId: "role-9",
      });
      expect(json).not.toContain("<@&role-9>");
      expect(payload.allowedMentions).toEqual({ roles: [] });
    });
  });

  describe("참가 버튼 처리", () => {
    function makeInteraction(customId = "nexus_join_room:room-1") {
      return {
        customId,
        user: { id: "discord-1" },
        showModal: jest.fn().mockResolvedValue(undefined),
        deferReply: jest.fn().mockResolvedValue(undefined),
        editReply: jest.fn().mockResolvedValue(undefined),
      };
    }

    it("연동된 계정이 없으면 참가시키지 않고 안내한다", async () => {
      const prisma = {
        authProvider: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const service = makeService(prisma);
      const joinRoom = jest.fn();
      service.setRoomJoiner({ joinRoom });
      const interaction = makeInteraction();

      await (service as any).handleJoinRoomButton(interaction);

      expect(joinRoom).not.toHaveBeenCalled();
      expect(interaction.editReply.mock.calls[0][0]).toContain(
        "NEXUS 계정을 찾지 못했습니다",
      );
    });

    it("연동된 계정이면 그 유저로 방에 참가시킨다", async () => {
      const prisma = {
        authProvider: {
          findFirst: jest.fn().mockResolvedValue({ userId: "nexus-1" }),
        },
        room: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ isPrivate: false, participants: [] }),
        },
      };
      const service = makeService(prisma);
      const joinRoom = jest.fn().mockResolvedValue({});
      service.setRoomJoiner({ joinRoom });
      const interaction = makeInteraction();

      await (service as any).handleJoinRoomButton(interaction);

      expect(joinRoom).toHaveBeenCalledWith("nexus-1", { roomId: "room-1" });
      expect(interaction.editReply.mock.calls[0][0]).toContain("참가했습니다");
    });

    it("참가 실패 사유를 그대로 보여주고 로비 링크를 함께 준다", async () => {
      // 정원 초과·이미 참가·비밀번호 필요 등은 joinRoom이 메시지로 알려준다.
      const prisma = {
        authProvider: {
          findFirst: jest.fn().mockResolvedValue({ userId: "nexus-1" }),
        },
        room: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ isPrivate: false, participants: [] }),
        },
      };
      const service = makeService(prisma);
      service.setRoomJoiner({
        joinRoom: jest.fn().mockRejectedValue(new Error("Room is full")),
      });
      const interaction = makeInteraction();

      await (service as any).handleJoinRoomButton(interaction);

      const reply = interaction.editReply.mock.calls[0][0];
      expect(reply).toContain("Room is full");
      expect(reply).toContain("/lol/tournaments/room-1/lobby");
    });

    it("배선 전이면 참가를 시도하지 않고 로비로 안내한다", async () => {
      const prisma = {
        authProvider: {
          findFirst: jest.fn().mockResolvedValue({ userId: "nexus-1" }),
        },
        room: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ isPrivate: false, participants: [] }),
        },
      };
      const service = makeService(prisma);
      const interaction = makeInteraction();

      await (service as any).handleJoinRoomButton(interaction);

      expect(interaction.editReply.mock.calls[0][0]).toContain(
        "/lol/tournaments/room-1/lobby",
      );
    });

    it("비공개 방이면 바로 참가하지 않고 비밀번호 모달을 띄운다", async () => {
      const prisma = {
        authProvider: {
          findFirst: jest.fn().mockResolvedValue({ userId: "nexus-1" }),
        },
        room: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ isPrivate: true, participants: [] }),
        },
      };
      const service = makeService(prisma);
      const joinRoom = jest.fn();
      service.setRoomJoiner({ joinRoom });
      const interaction = makeInteraction();

      await (service as any).handleJoinRoomButton(interaction);

      expect(interaction.showModal).toHaveBeenCalledTimes(1);
      expect(interaction.deferReply).not.toHaveBeenCalled();
      expect(joinRoom).not.toHaveBeenCalled();
    });

    it("비공개 방이어도 이미 참가 중이면 모달 없이 처리한다", async () => {
      const prisma = {
        authProvider: {
          findFirst: jest.fn().mockResolvedValue({ userId: "nexus-1" }),
        },
        room: {
          findUnique: jest.fn().mockResolvedValue({
            isPrivate: true,
            participants: [{ userId: "nexus-1" }],
          }),
        },
      };
      const service = makeService(prisma);
      service.setRoomJoiner({ joinRoom: jest.fn().mockResolvedValue({}) });
      const interaction = makeInteraction();

      await (service as any).handleJoinRoomButton(interaction);

      expect(interaction.showModal).not.toHaveBeenCalled();
      expect(interaction.deferReply).toHaveBeenCalled();
    });

    it("모달로 받은 비밀번호를 넘겨 참가시킨다", async () => {
      const prisma = {
        authProvider: {
          findFirst: jest.fn().mockResolvedValue({ userId: "nexus-1" }),
        },
      };
      const service = makeService(prisma);
      const joinRoom = jest.fn().mockResolvedValue({});
      service.setRoomJoiner({ joinRoom });
      const interaction = {
        ...makeInteraction("nexus_join_room_pw:room-1"),
        fields: { getTextInputValue: jest.fn().mockReturnValue(" 1234 ") },
      };

      await (service as any).handleJoinRoomPasswordSubmit(interaction);

      expect(joinRoom).toHaveBeenCalledWith("nexus-1", {
        roomId: "room-1",
        password: "1234",
      });
      expect(interaction.editReply.mock.calls[0][0]).toContain("참가했습니다");
    });
  });
});

describe("DiscordBotService 교차 서버 공지 사본", () => {
  const config = {
    get: jest.fn((key: string) =>
      key === "APP_URL" ? "https://labs-nexus.com" : "",
    ),
  };
  const service = new DiscordBotService(
    config as any,
    {} as any,
    { emit: jest.fn() } as any,
    { get: jest.fn(), set: jest.fn(), del: jest.fn() } as any,
    { ensureRecruitEmojis: jest.fn() } as any,
  );

  function render(originGuildName: string | null) {
    const payload = service.buildRoomRecruitMessage(
      "room-1",
      "테스트 내전",
      "방장",
      10,
      "AUCTION",
      false,
      ["a"],
      originGuildName ? undefined : { guildId: "g1", channelId: "v1" },
      {},
      null,
      originGuildName,
    );
    return JSON.stringify(payload.components[0].toJSON());
  }

  it("사본에는 어느 서버 내전인지 표시한다", () => {
    // 출처를 숨기면 우리 서버 공지로 오해하고 들어왔다가 낯선 사람들과 만난다.
    expect(render("롤파크")).toContain("롤파크");
  });

  it("사본에는 음성채널 버튼 대신 안내 문구를 둔다", () => {
    // 다른 서버 멤버는 원 서버 음성채널에 못 들어가므로 버튼이 무의미하다.
    const copy = render("롤파크");
    expect(copy).not.toContain("음성채널 참가");
    expect(copy).toContain("음성 채널은");
  });

  it("원 서버 공지에는 출처 표기가 없고 음성채널 버튼이 있다", () => {
    const origin = render(null);
    expect(origin).toContain("음성채널 참가");
    expect(origin).not.toContain("에서 열린 내전입니다");
  });

  it("사본에서도 참가 버튼은 그대로 동작한다", () => {
    expect(render("롤파크")).toContain("nexus_join_room:room-1");
  });
});

/**
 * 배그 방을 디스코드에서 여는 경로.
 *
 * `/nexus schedule` 이 롤 전용이라 봇으로는 배그 방을 못 열고 있었다.
 * 게임·경기 모드·플랫폼을 받아 그대로 넘기는지, 그리고 게임에 맞는 기본 정원을
 * 고르는지를 본다 — 롤 기본값 10명을 배그에 그대로 쓰면 정원 오류로 튕긴다.
 */
// 배그를 고르는 경우는 1단계(2026-12-14)부터 「배그 명령 거절」 묶음이 맡는다.
describe("DiscordBotService 배그 예약 개설", () => {
  const config = {
    get: jest.fn((key: string) =>
      key === "APP_URL" ? "https://labs-nexus.com" : "",
    ),
  };
  const prisma = {
    authProvider: {
      findFirst: jest.fn().mockResolvedValue({ userId: "user-1" }),
    },
    discordGuildLink: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const eventEmitter = { emit: jest.fn() };
  const redis = { get: jest.fn(), set: jest.fn(), del: jest.fn() };
  const emojiService = { ensureRecruitEmojis: jest.fn() };

  let service: DiscordBotService;
  let createRoom: jest.Mock;
  let reply: jest.Mock;

  const makeInteraction = (options: Record<string, unknown>) => {
    reply = jest.fn();
    return {
      guildId: "guild-1",
      user: { id: "discord-1" },
      deferReply: jest.fn(),
      editReply: reply,
      options: {
        getString: (name: string, _required?: boolean) =>
          (options[name] as string) ?? null,
        getInteger: (name: string) => (options[name] as number) ?? null,
      },
    } as any;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DiscordBotService(
      config as any,
      prisma as any,
      eventEmitter as any,
      redis as any,
      emojiService as any,
    );
    createRoom = jest
      .fn()
      .mockResolvedValue({ id: "room-1", gameTitle: "PUBG" });
    service.setRoomJoiner({ joinRoom: jest.fn(), createRoom } as any);
  });

  const schedule = (interaction: any) =>
    (service as any).handleScheduleCommand(interaction);

  it("게임을 안 고르면 롤이고 배그 필드는 넘기지 않는다", async () => {
    await schedule(makeInteraction({ time: "21:00", mode: "AUCTION" }));
    const dto = createRoom.mock.calls[0][1];
    expect(dto.gameTitle).toBe("LOL");
    expect(dto.pubgGameMode).toBeUndefined();
    expect(dto.pubgPlatform).toBeUndefined();
    expect(dto.maxParticipants).toBe(10);
  });

  // 40명은 롤(8팀)과 배그 양쪽 선택지에 다 있다 — 배그 옵션으로 오해해 막으면 안 된다
  it("게임 없이 40명을 고르면 롤 40명 방을 만든다", async () => {
    await schedule(
      makeInteraction({ time: "21:00", mode: "AUCTION", size: 40 }),
    );
    const dto = createRoom.mock.calls[0][1];
    expect(dto.gameTitle).toBe("LOL");
    expect(dto.maxParticipants).toBe(40);
  });
});

describe("DiscordBotService 진행 패널", () => {
  const config = {
    get: jest.fn((key: string) =>
      key === "APP_URL" ? "https://labs-nexus.com" : "",
    ),
  };
  const prisma = {
    room: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    },
    team: { findMany: jest.fn().mockResolvedValue([]) },
    matchSeries: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const redis = {
    get: jest.fn(),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };
  const emojiService = {
    ensureRecruitEmojis: jest.fn().mockResolvedValue({}),
  };

  const notif = {
    guildId: "guild-1",
    channelId: "text-1",
    messageId: "message-1",
    roomName: "금요일 내전",
    hostName: "host",
    maxPlayers: 10,
    teamMode: "AUCTION",
    isPrivate: false,
    voiceChannelId: "voice-1",
  };

  const liveRoom = {
    name: "금요일 내전",
    gameTitle: "LOL",
    pubgPlatform: null,
    status: "IN_PROGRESS",
    maxParticipants: 10,
    teamMode: "AUCTION",
    isPrivate: false,
    scheduledAt: null,
    completedAt: null,
    updatedAt: new Date("2026-09-22T12:00:00Z"),
    host: { username: "host" },
    participants: [],
    discordChannels: [{ channelId: "voice-1" }],
  };

  let service: DiscordBotService;
  let edit: jest.Mock;

  const textOf = (payload: any): string => {
    const out: string[] = [];
    const walk = (component: any) => {
      if (component.type === 10) out.push(component.content);
      for (const child of component.components ?? []) walk(child);
      if (component.accessory) walk(component.accessory);
    };
    walk(payload.components[0].toJSON());
    return out.join("\n");
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DiscordBotService(
      config as any,
      prisma as any,
      { emit: jest.fn() } as any,
      redis as any,
      emojiService as any,
    );
    service.storeRoomNotifications("room-1", [notif]);
    edit = jest.fn().mockResolvedValue(undefined);
    (service as any).client = {
      isReady: () => true,
      guilds: {
        fetch: jest.fn().mockResolvedValue({
          channels: {
            fetch: jest.fn().mockResolvedValue({
              isTextBased: () => true,
              messages: { fetch: jest.fn().mockResolvedValue({ edit }) },
            }),
          },
        }),
      },
    };
  });

  it("시작된 방은 모집 카드 대신 진행 카드로 다시 그린다", async () => {
    prisma.room.findUnique.mockResolvedValue(liveRoom);
    prisma.team.findMany.mockResolvedValue([
      {
        id: "ta",
        name: "블루팀",
        captainId: "u1",
        captain: { username: "팀장" },
        members: [
          { userId: "u1", user: { username: "팀장" } },
          { userId: "u2", user: { username: "선수" } },
        ],
      },
    ]);

    await service.updateRoomNotification("room-1");

    expect(edit).toHaveBeenCalledTimes(1);
    const text = textOf(edit.mock.calls[0][0]);
    expect(text).toContain("경기 진행 중");
    // 팀장이 팀원 목록에 한 번 더 나오지 않는다
    expect(text).toContain("**블루팀**  👑 팀장 · 선수");
    expect(text).not.toContain("모집 현황");
  });

  it("그린 내용이 같으면 다시 수정하지 않는다", async () => {
    prisma.room.findUnique.mockResolvedValue(liveRoom);

    await service.updateRoomNotification("room-1");
    await service.updateRoomNotification("room-1");
    expect(edit).toHaveBeenCalledTimes(1);

    // 상태가 바뀌면 다시 그린다
    prisma.room.findUnique.mockResolvedValue({
      ...liveRoom,
      status: "COMPLETED",
    });
    await service.updateRoomNotification("room-1");
    expect(edit).toHaveBeenCalledTimes(2);
    expect(textOf(edit.mock.calls[1][0])).toContain("내전 종료");
  });

  it("방이 이미 없으면 캐시로 모집 카드를 되살리지 않는다", async () => {
    prisma.room.findUnique.mockResolvedValue(null);
    await service.updateRoomNotification("room-1");
    expect(edit).not.toHaveBeenCalled();
  });

  it("해산하면 공지를 닫고 캐시를 비워 이후 갱신이 되살리지 못하게 한다", async () => {
    const closed = await service.dissolveRoomNotification("room-1");

    expect(closed).toBe(1);
    expect(textOf(edit.mock.calls[0][0])).toContain("방이 해산되었습니다");
    expect(redis.del).toHaveBeenCalledWith("discord:room-notification:room-1");

    redis.get.mockResolvedValue(null);
    prisma.room.findUnique.mockResolvedValue(liveRoom);
    await service.updateRoomNotification("room-1");
    expect(edit).toHaveBeenCalledTimes(1);
  });

  it("주기 동기화는 진행 중인 방과 막 끝난 방만 훑는다", async () => {
    prisma.room.findMany.mockResolvedValue([{ id: "room-1" }]);
    prisma.room.findUnique.mockResolvedValue(liveRoom);

    await expect(service.syncActiveRoomPanels()).resolves.toBe(1);

    const where = prisma.room.findMany.mock.calls[0][0].where;
    expect(where.OR[0].status.in).toEqual(
      expect.arrayContaining(["DRAFT", "IN_PROGRESS"]),
    );
    expect(where.OR[0].status.in).not.toContain("WAITING");
    expect(where.OR[1].status).toBe("COMPLETED");
    expect(edit).toHaveBeenCalledTimes(1);
  });
});

/**
 * 배그 분리 1단계(2026-12-14) — 디스코드가 캐시한 옛 명령 옵션으로 배그를 골라도
 * 방을 만들거나 배그 순위를 읽지 않고 안내로 답한다. 2단계에서 옵션이 사라진다.
 */
describe("DiscordBotService 배그 명령 거절", () => {
  const options: Record<string, string> = {
    game: "PUBG",
    pubgmode: "KILL_MATCH",
    platform: "STEAM",
    mode: "AUCTION",
    time: "21:00",
  };

  function build(given: Record<string, string | number> = options) {
    const prisma = {
      authProvider: { findFirst: jest.fn() },
      user: { findFirst: jest.fn(), findUnique: jest.fn() },
      room: { create: jest.fn() },
    };
    const service = new DiscordBotService(
      { get: jest.fn().mockReturnValue("") } as any,
      prisma as any,
      { emit: jest.fn() } as any,
      { get: jest.fn(), set: jest.fn(), del: jest.fn() } as any,
      { ensureRecruitEmojis: jest.fn() } as any,
    );
    const interaction = {
      guildId: "guild-1",
      user: { id: "discord-user-1" },
      options: {
        getString: jest.fn((name: string) =>
          typeof given[name] === "string" ? given[name] : null,
        ),
        getUser: jest.fn().mockReturnValue(null),
        getInteger: jest.fn((name: string) =>
          typeof given[name] === "number" ? given[name] : null,
        ),
        getBoolean: jest.fn().mockReturnValue(null),
      },
      deferReply: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
      reply: jest.fn().mockResolvedValue(undefined),
    };
    return { service, prisma, interaction };
  }

  /** 응답(reply 또는 editReply)으로 나간 내용 전부 */
  function replied(interaction: ReturnType<typeof build>["interaction"]) {
    return JSON.stringify([
      ...interaction.reply.mock.calls,
      ...interaction.editReply.mock.calls,
    ]);
  }

  it.each(["handleStatsCommand", "handleLeaderboardCommand"])(
    "%s 는 배그를 고르면 안내로 답하고 아무것도 읽지 않는다",
    async (handler) => {
      const { service, prisma, interaction } = build();

      await (service as any)[handler](interaction);

      expect(replied(interaction)).toContain(RETIRED_GAME_NOTICE);
      expect(prisma.user.findFirst).not.toHaveBeenCalled();
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    },
  );

  it("개설 명령은 배그를 고르면 안내로 답하고 방을 만들지 않는다", async () => {
    const { service, prisma, interaction } = build();

    await (service as any).handleScheduleCommand(interaction);

    expect(replied(interaction)).toContain(RETIRED_GAME_NOTICE);
    expect(prisma.authProvider.findFirst).not.toHaveBeenCalled();
    expect(prisma.room.create).not.toHaveBeenCalled();
  });

  // 게임을 안 고르면 롤로 보는데, 배그 전용 옵션만 넣은 호출은 배그 방을 열려던 것이다.
  // 조용히 무시하고 롤 방을 만들면 엉뚱한 모집 공지가 올라간다.
  it.each([
    ["배그 모드만", { pubgmode: "KILL_MATCH" }],
    ["배그 플랫폼만", { platform: "STEAM" }],
    ["배그 전용 정원(32명)만", { size: 32 }],
  ])(
    "개설 명령은 게임 없이 %s 넣어도 안내로 답하고 방을 만들지 않는다",
    async (_name, extra) => {
      const { service, prisma, interaction } = build({
        mode: "AUCTION",
        time: "21:00",
        ...extra,
      });
      const createRoom = jest.fn();
      service.setRoomJoiner({ joinRoom: jest.fn(), createRoom } as any);

      await (service as any).handleScheduleCommand(interaction);

      expect(replied(interaction)).toContain(RETIRED_GAME_NOTICE);
      expect(prisma.authProvider.findFirst).not.toHaveBeenCalled();
      expect(createRoom).not.toHaveBeenCalled();
    },
  );
});
