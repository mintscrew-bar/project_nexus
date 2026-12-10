import { Test, TestingModule } from "@nestjs/testing";
import { AuctionService, AuctionState } from "./auction.service";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import {
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from "@nestjs/common";
import { RoomStatus, TeamMode } from "@nexus/database";

describe("AuctionService", () => {
  let service: AuctionService;
  let prisma: any;
  let redis: any;

  beforeEach(async () => {
    prisma = {
      room: {
        findUnique: jest.fn(),
      },
      team: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ remainingBudget: 1000 }),
        update: jest.fn(),
      },
      teamMember: {
        count: jest.fn(),
        create: jest.fn(),
      },
      roomParticipant: {
        findFirst: jest.fn().mockResolvedValue({ id: "p1", teamId: null }),
        update: jest.fn(),
      },
      auctionBid: {
        create: jest.fn(),
      },
      // $transaction: 콜백에 prisma 자신을 tx로 넘겨 단위 테스트에서 트랜잭션 동작 시뮬레이션
      $transaction: jest.fn((cb: (tx: any) => Promise<any>) => cb(prisma)),
    };

    redis = {
      get: jest.fn(),
      set: jest.fn().mockResolvedValue("OK"),
      del: jest.fn().mockResolvedValue(1),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuctionService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();

    service = module.get<AuctionService>(AuctionService);
  });

  describe("경매 완료", () => {
    it("디스코드 팀 이동을 기다리지 않는다", async () => {
      // 이동을 기다리면 auction-complete 알림과 역할 선택이 그만큼 늦는다.
      prisma.room.update = jest.fn().mockResolvedValue({});
      const discordVoice = {
        handleTeamAssignment: jest.fn().mockReturnValue(new Promise(() => {})),
        queueTeamAssignment: jest.fn(),
      };
      (service as any).discordVoiceService = discordVoice;

      await service.completeAuction("room-1");

      expect(discordVoice.queueTeamAssignment).toHaveBeenCalledWith("room-1");
      expect(discordVoice.handleTeamAssignment).not.toHaveBeenCalled();
    });
  });

  describe("auction participant ordering", () => {
    it("uses MMR descending and joinedAt as the stable tie breaker", () => {
      const participants = [
        {
          userId: "gold-late",
          joinedAt: new Date("2026-01-02T00:00:00Z"),
          user: {
            riotAccounts: [{ tier: "GOLD", rank: "I", lp: 0 }],
          },
        },
        {
          userId: "diamond",
          joinedAt: new Date("2026-01-03T00:00:00Z"),
          user: {
            riotAccounts: [{ tier: "DIAMOND", rank: "IV", lp: 0 }],
          },
        },
        {
          userId: "gold-early",
          joinedAt: new Date("2026-01-01T00:00:00Z"),
          user: {
            riotAccounts: [{ tier: "GOLD", rank: "I", lp: 0 }],
          },
        },
      ];

      const sorted = (service as any)._sortAuctionParticipants(participants);

      expect(sorted.map((participant: any) => participant.userId)).toEqual([
        "diamond",
        "gold-early",
        "gold-late",
      ]);
      expect(participants[0].userId).toBe("gold-late");
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("startAuction — 정원 충족", () => {
    const hostId = "host-1";
    const roomId = "room-1";

    const participants = (count: number) =>
      new Array(count).fill(0).map((_, i) => ({
        id: `p${i}`,
        userId: `u${i}`,
        role: "PLAYER",
        user: { username: `user${i}`, riotAccounts: [], pubgAccounts: [] },
      }));

    /**
     * 배그는 정원이 차야 편성을 시작한다.
     *
     * 덜 찬 채로 경매를 돌리면 팀이 실제 인원으로 만들어지는데, 스크림은
     * "전 팀 4인 스쿼드"를 요구해 생성이 거부된다. 그 시점엔 편성이 이미
     * 끝나 되돌릴 수도 없어 방이 막다른 길에 들어간다.
     */
    it("배그 방은 정원이 덜 차면 경매를 시작하지 않는다", async () => {
      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        hostId,
        gameTitle: "PUBG",
        pubgGameMode: "KILL_MATCH",
        maxParticipants: 16,
        status: RoomStatus.WAITING,
        teamMode: TeamMode.AUCTION,
        participants: participants(12),
        teams: [],
        captainSelection: "TIER",
      });

      await expect(service.startAuction(hostId, roomId)).rejects.toThrow(
        "모든 팀 자리가 채워져야 경매를 시작할 수 있습니다. (현재 12/16명)",
      );
    });

    it("롤 방은 정원이 덜 차도 경매를 시작할 수 있다", async () => {
      // 정원 미달 테스트 로비는 롤에서 계속 허용한다.
      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        hostId,
        gameTitle: "LOL",
        maxParticipants: 20,
        status: RoomStatus.WAITING,
        teamMode: TeamMode.AUCTION,
        participants: participants(10),
        teams: [],
        captainSelection: "TIER",
      });

      // 정원 게이트를 지나 다음 단계로 넘어간다. 그 뒤 어디서 멈추는지는
      // 이 테스트의 관심이 아니라, "정원 때문에 막히지 않는다"만 본다.
      const error = await service
        .startAuction(hostId, roomId)
        .then(() => null)
        .catch((e: Error) => e);
      expect(String(error?.message ?? "")).not.toContain(
        "모든 팀 자리가 채워져야",
      );
    });
  });

  describe("placeBid", () => {
    const roomId = "room-1";
    const userId = "user-1";
    const teamId = "team-1";

    it("경매가 시작되지 않았으면 BadRequestException을 던진다", async () => {
      await expect(service.placeBid(userId, roomId, 100)).rejects.toThrow(
        BadRequestException,
      );
    });

    it("방을 찾을 수 없으면 NotFoundException을 던진다", async () => {
      // 강제로 private auctionStates에 상태 주입 (테스트용)
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: Date.now() + 10000,
        bidIncrement: 100,
      });

      prisma.room.findUnique.mockResolvedValue(null);

      await expect(service.placeBid(userId, roomId, 100)).rejects.toThrow(
        NotFoundException,
      );
    });

    it("주장이 아니면 ForbiddenException을 던진다", async () => {
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: Date.now() + 10000,
        bidIncrement: 100,
      });

      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        minBidIncrement: 100,
      });
      prisma.team.findFirst.mockResolvedValue(null);

      await expect(service.placeBid(userId, roomId, 100)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it("예산이 부족하면 BadRequestException을 던진다", async () => {
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 500,
        currentHighestBidder: "other-team",
        timerEnd: Date.now() + 10000,
        bidIncrement: 100,
      });

      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        minBidIncrement: 100,
      });
      prisma.team.findFirst.mockResolvedValue({
        id: teamId,
        remainingBudget: 600,
        _count: { members: 0 },
      });

      // amount 700 > 600 budget
      await expect(service.placeBid(userId, roomId, 700)).rejects.toThrow(
        BadRequestException,
      );
    });

    it("입찰이 성공하면 DB에 기록하고 상태를 업데이트한다", async () => {
      const now = 1_700_000_000_000;
      jest.spyOn(Date, "now").mockReturnValue(now);

      const state: AuctionState = {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 500,
        currentHighestBidder: "other-team",
        timerEnd: now + 10000,
        yuchalCount: 0,
        maxYuchalCycles: 1,
        bidIncrement: 100,
        botCaptainIds: [],
      };
      (service as any).auctionStates.set(roomId, state);

      prisma.room.findUnique.mockImplementation(({ include }: any) => {
        if (include?.participants) {
          return Promise.resolve({
            id: roomId,
            participants: [
              { id: "p1", userId: "user-p1", user: { username: "Player1" } },
            ],
          });
        }
        return Promise.resolve({
          id: roomId,
          minBidIncrement: 100,
          bidTimeLimit: 30,
        });
      });

      prisma.team.findFirst.mockResolvedValue({
        id: teamId,
        remainingBudget: 1000,
        _count: { members: 0 },
        captain: { username: "Captain1" },
      });
      // 트랜잭션 내 예산 재확인 쿼리 목
      prisma.team.findUnique.mockResolvedValue({ remainingBudget: 1000 });
      prisma.teamMember.count.mockResolvedValue(0);

      const bidAmount = 600;
      const result = await service.placeBid(userId, roomId, bidAmount);

      expect(prisma.auctionBid.create).toHaveBeenCalled();
      expect(result.currentHighestBid).toBe(bidAmount);
      expect(result.currentHighestBidder).toBe(teamId);
      expect(result.timerEnd).toBe(now + 20000);
    });

    /**
     * 팀 정원이 5로 박혀 있어 배그 경매가 두 군데서 어긋났다.
     *
     * 하나는 예비금이다. 배그 팀은 4인인데 다섯 번째 자리 몫까지 남겨,
     * 화면이 계산한 입찰 가능액을 서버가 예산 부족으로 거부했다.
     * 다른 하나는 만석 판정이다. 4명이 찬 배그 팀이 다섯 번째 선수를
     * 낙찰받을 수 있어, 그러면 다른 팀이 3명으로 남아 스크림이 안 열린다.
     */
    describe("배그 4인 스쿼드", () => {
      const pubgState = (now: number): AuctionState => ({
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: now + 10000,
        yuchalCount: 0,
        maxYuchalCycles: 1,
        bidIncrement: 100,
        botCaptainIds: [],
      });

      const mockPubgRoom = () =>
        prisma.room.findUnique.mockImplementation(({ include }: any) => {
          if (include?.participants) {
            return Promise.resolve({
              id: roomId,
              gameTitle: "PUBG",
              participants: [
                { id: "p1", userId: "user-p1", user: { username: "Player1" } },
              ],
            });
          }
          return Promise.resolve({
            id: roomId,
            gameTitle: "PUBG",
            pubgGameMode: "KILL_MATCH",
            maxParticipants: 16,
            minBidIncrement: 100,
            bidTimeLimit: 30,
          });
        });

      it("팀장만 있는 팀의 예비금은 남은 세 자리 몫이다", async () => {
        const now = 1_700_000_000_000;
        jest.spyOn(Date, "now").mockReturnValue(now);
        (service as any).auctionStates.set(roomId, pubgState(now));
        mockPubgRoom();
        prisma.team.findFirst.mockResolvedValue({
          id: teamId,
          remainingBudget: 1000,
          _count: { members: 1 },
          captain: { username: "Captain1" },
        });
        prisma.team.findUnique.mockResolvedValue({ remainingBudget: 1000 });
        prisma.teamMember.count.mockResolvedValue(1);

        // 남은 자리 3개 → 예비금 200 → 입찰 가능 800.
        // 롤 기준(5인)이면 예비금 300 이라 800 이 거부됐다.
        const result = await service.placeBid(userId, roomId, 800);
        expect(result.currentHighestBid).toBe(800);
      });

      it("예비금을 넘는 입찰은 여전히 막는다", async () => {
        const now = 1_700_000_000_000;
        jest.spyOn(Date, "now").mockReturnValue(now);
        (service as any).auctionStates.set(roomId, pubgState(now));
        mockPubgRoom();
        prisma.team.findFirst.mockResolvedValue({
          id: teamId,
          remainingBudget: 1000,
          _count: { members: 1 },
          captain: { username: "Captain1" },
        });

        await expect(service.placeBid(userId, roomId, 900)).rejects.toThrow(
          BadRequestException,
        );
      });

      it("4명이 찬 배그 팀은 더 입찰할 수 없다", async () => {
        const now = 1_700_000_000_000;
        jest.spyOn(Date, "now").mockReturnValue(now);
        (service as any).auctionStates.set(roomId, pubgState(now));
        mockPubgRoom();
        prisma.team.findFirst.mockResolvedValue({
          id: teamId,
          remainingBudget: 1000,
          _count: { members: 4 },
          captain: { username: "Captain1" },
        });

        await expect(service.placeBid(userId, roomId, 100)).rejects.toThrow(
          "Team is already full",
        );
      });
    });

    it("입찰하면 기존 종료 시각에 10초를 더한다", async () => {
      const now = 1_700_000_000_000;
      jest.spyOn(Date, "now").mockReturnValue(now);

      const state: AuctionState = {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 500,
        currentHighestBidder: "other-team",
        timerEnd: now + 3000,
        yuchalCount: 0,
        maxYuchalCycles: 1,
        bidIncrement: 100,
        botCaptainIds: [],
      };
      (service as any).auctionStates.set(roomId, state);

      prisma.room.findUnique.mockImplementation(({ include }: any) => {
        if (include?.participants) {
          return Promise.resolve({
            id: roomId,
            participants: [
              { id: "p1", userId: "user-p1", user: { username: "Player1" } },
            ],
          });
        }
        return Promise.resolve({
          id: roomId,
          minBidIncrement: 100,
          bidTimeLimit: 30,
        });
      });

      prisma.team.findFirst.mockResolvedValue({
        id: teamId,
        remainingBudget: 1000,
        _count: { members: 0 },
        captain: { username: "Captain1" },
      });
      prisma.team.findUnique.mockResolvedValue({ remainingBudget: 1000 });
      prisma.teamMember.count.mockResolvedValue(0);

      const result = await service.placeBid(userId, roomId, 600);

      expect(result.timerEnd).toBe(now + 13000);
    });

    it("입찰 연장 후 남은 시간은 30초를 넘지 않는다", () => {
      const now = 1_700_000_000_000;
      jest.spyOn(Date, "now").mockReturnValue(now);

      const extendedTimerEnd = (service as any).getExtendedBidTimerEnd(
        now + 25000,
      );

      expect(extendedTimerEnd).toBe(now + 30000);
    });

    it("기본 남은 시간이 30초보다 길면 입찰로 시간을 줄이지 않는다", () => {
      const now = 1_700_000_000_000;
      jest.spyOn(Date, "now").mockReturnValue(now);

      const extendedTimerEnd = (service as any).getExtendedBidTimerEnd(
        now + 60000,
      );

      expect(extendedTimerEnd).toBe(now + 60000);
    });
  });

  describe("resolveCurrentBid", () => {
    const roomId = "room-1";

    beforeEach(() => {
      // Setup default auction state
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 500,
        currentHighestBidder: "team-winner",
        timerEnd: Date.now() + 10000,
        yuchalCount: 0,
        maxYuchalCycles: 2,
        bidIncrement: 100,
      });
    });

    it("낙찰자가 있으면 DB에 기록하고 상태를 초기화한다 (Sold)", async () => {
      const now = 1_700_000_000_000;
      jest.spyOn(Date, "now").mockReturnValue(now);

      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        bidTimeLimit: 30,
        participants: [{ id: "p1", userId: "user-p1" }],
        teams: [],
      });
      prisma.team.findUnique.mockResolvedValue({
        id: "team-winner",
        remainingBudget: 1000,
      });
      prisma.$transaction = jest.fn((cb) => cb(prisma));
      prisma.team.update = jest.fn();
      prisma.teamMember.create = jest.fn();
      prisma.roomParticipant.update = jest.fn();

      const result = await service.resolveCurrentBid(roomId);

      expect(result.sold).toBe(true);
      expect(prisma.teamMember.create).toHaveBeenCalled();

      const state = (service as any).auctionStates.get(roomId);
      expect(state.currentHighestBid).toBe(0);
      expect(state.currentHighestBidder).toBeNull();
      expect(state.timerEnd).toBe(0);
    });

    it("다음 매물 시작 시 방 설정 시간으로 타이머를 재시작한다", async () => {
      const now = 1_700_000_000_000;
      jest.spyOn(Date, "now").mockReturnValue(now);

      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: 0,
        yuchalCount: 0,
        maxYuchalCycles: 2,
        bidIncrement: 100,
        botCaptainIds: [],
      });

      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        bidTimeLimit: 30,
      });

      const state = await service.restartBidTimer(roomId);

      expect(state?.timerEnd).toBe(now + 30000);
    });

    it("입찰자가 없으면 유찰 카운트를 올리고 재경매한다 (Yuchal - Re-auction)", async () => {
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: Date.now() + 10000,
        yuchalCount: 0,
        maxYuchalCycles: 2,
        bidIncrement: 100,
      });

      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        minBidIncrement: 100,
        participants: [{ id: "p1", userId: "user-p1" }],
        teams: [
          { id: "t1", remainingBudget: 1000, _count: { members: 2 } },
          { id: "t2", remainingBudget: 900, _count: { members: 2 } },
        ],
      });

      const result = await service.resolveCurrentBid(roomId);

      expect(result.sold).toBe(false);
      const state = (service as any).auctionStates.get(roomId);
      expect(state.yuchalCount).toBe(1);
    });

    it("여러 팀이 아직 입찰 가능하면 유찰 한도에 도달해도 0원 자동배정하지 않고 다음 선수로 넘긴다", async () => {
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: Date.now() + 10000,
        yuchalCount: 1,
        maxYuchalCycles: 2,
        bidIncrement: 100,
      });

      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        minBidIncrement: 100,
        participants: [
          { id: "p1", userId: "user-p1" },
          { id: "p2", userId: "user-p2" },
        ],
        teams: [
          { id: "t1", remainingBudget: 1000, _count: { members: 2 } },
          { id: "t2", remainingBudget: 900, _count: { members: 2 } },
        ],
      });

      const result = await service.resolveCurrentBid(roomId);

      expect(result.sold).toBe(false);
      expect(result.player?.userId).toBe("user-p1");
      expect(result.yuchalCount).toBe(2);
      expect(prisma.teamMember.create).not.toHaveBeenCalled();
      expect(prisma.roomParticipant.update).not.toHaveBeenCalled();
      expect(prisma.auctionBid.create).not.toHaveBeenCalled();

      const state = (service as any).auctionStates.get(roomId);
      expect(state.currentPlayerIndex).toBe(1);
      expect(state.yuchalCount).toBe(0);
      expect(state.currentHighestBidder).toBeNull();
    });

    it("shows every player once before starting the next unsold cycle", async () => {
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: Date.now() + 10000,
        yuchalCount: 0,
        maxYuchalCycles: 2,
        bidIncrement: 100,
        deferredPlayerIds: [],
        yuchalCountsByPlayer: {},
      });

      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        minBidIncrement: 100,
        participants: [
          { id: "p1", userId: "user-p1" },
          { id: "p2", userId: "user-p2" },
          { id: "p3", userId: "user-p3" },
        ],
        teams: [
          { id: "t1", remainingBudget: 1000, _count: { members: 2 } },
          { id: "t2", remainingBudget: 900, _count: { members: 2 } },
        ],
      });

      const seenPlayers: string[] = [];
      for (let index = 0; index < 4; index += 1) {
        const result = await service.resolveCurrentBid(roomId);
        seenPlayers.push(result.player?.userId);
      }

      expect(seenPlayers).toEqual(["user-p1", "user-p2", "user-p3", "user-p1"]);
      const state = (service as any).auctionStates.get(roomId);
      expect(state.yuchalCountsByPlayer).toEqual({ p1: 2, p2: 1, p3: 1 });
      expect(state.currentPlayerIndex).toBe(1);
    });

    it("does not repeat a player within the same unsold cycle even when restored state contains duplicates", async () => {
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: Date.now() + 10000,
        yuchalCount: 1,
        maxYuchalCycles: 2,
        bidIncrement: 100,
        deferredPlayerIds: ["p1", "p1"],
        yuchalCountsByPlayer: { p1: 1 },
      });

      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        minBidIncrement: 100,
        participants: [
          { id: "p1", userId: "user-p1" },
          { id: "p2", userId: "user-p2" },
          { id: "p3", userId: "user-p3" },
        ],
        teams: [
          { id: "t1", remainingBudget: 1000, _count: { members: 2 } },
          { id: "t2", remainingBudget: 900, _count: { members: 2 } },
        ],
      });

      const seenPlayers: string[] = [];
      for (let index = 0; index < 3; index += 1) {
        const result = await service.resolveCurrentBid(roomId);
        seenPlayers.push(result.player?.userId);
      }

      expect(seenPlayers).toEqual(["user-p2", "user-p3", "user-p1"]);
      const state = (service as any).auctionStates.get(roomId);
      expect(state.deferredPlayerIds).toEqual(["p1"]);
    });

    it("keeps earlier unsold players deferred when a later player is sold", async () => {
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: Date.now() + 10000,
        yuchalCount: 0,
        maxYuchalCycles: 2,
        bidIncrement: 100,
        deferredPlayerIds: [],
        yuchalCountsByPlayer: {},
      });

      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        minBidIncrement: 100,
        participants: [
          { id: "p1", userId: "user-p1" },
          { id: "p2", userId: "user-p2" },
          { id: "p3", userId: "user-p3" },
        ],
        teams: [
          { id: "t1", remainingBudget: 1000, _count: { members: 2 } },
          { id: "t2", remainingBudget: 900, _count: { members: 2 } },
        ],
      });

      const firstResult = await service.resolveCurrentBid(roomId);
      expect(firstResult.player?.userId).toBe("user-p1");

      const state = (service as any).auctionStates.get(roomId);
      state.currentHighestBid = 500;
      state.currentHighestBidder = "t1";
      prisma.team.findUnique.mockResolvedValue({
        id: "t1",
        remainingBudget: 1000,
      });

      const soldResult = await service.resolveCurrentBid(roomId);

      expect(soldResult.player?.userId).toBe("user-p2");
      expect(state.deferredPlayerIds).toEqual(["p1"]);
      expect(state.currentPlayerIndex).toBe(1);
    });
  });

  describe("current item fold (입찰 포기)", () => {
    const roomId = "room-fold";
    const currentPlayer = {
      id: "participant-1",
      userId: "player-1",
      user: { riotAccounts: [] },
    };

    beforeEach(() => {
      (service as any).auctionStates.set(roomId, {
        roomId,
        currentPlayerIndex: 0,
        currentHighestBid: 0,
        currentHighestBidder: null,
        timerEnd: Date.now() + 30_000,
        yuchalCount: 0,
        maxYuchalCycles: 3,
        bidIncrement: 100,
        botCaptainIds: [],
        deferredPlayerIds: [],
        yuchalCountsByPlayer: {},
        skipVotePlayerId: "participant-1",
        skipTeamIds: [],
        skipVotesRequired: 3,
      });
      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        participants: [currentPlayer],
        teams: [
          { id: "team-1", captainId: "captain-1", _count: { members: 2 } },
          { id: "team-2", captainId: "captain-2", _count: { members: 2 } },
          { id: "team-3", captainId: "captain-3", _count: { members: 2 } },
        ],
      });
    });

    it("입찰자가 없으면 전원이 포기해야 마감(유찰)한다", async () => {
      await service.foldCurrentItem("captain-1", roomId);
      const duplicate = await service.foldCurrentItem("captain-1", roomId);
      await service.foldCurrentItem("captain-2", roomId);
      const beforeFinalFold = (service as any).auctionStates.get(roomId);

      // 같은 팀의 중복 포기는 집계에 다시 반영되지 않는다
      expect(duplicate.voteCount).toBe(1);
      expect(beforeFinalFold.timerEnd).toBeGreaterThan(Date.now());

      const result = await service.foldCurrentItem("captain-3", roomId);

      expect(result).toMatchObject({
        voteCount: 3,
        requiredVotes: 3,
        allCaptainsAgreed: true,
      });
      expect(beforeFinalFold.timerEnd).toBeLessThanOrEqual(Date.now());
    });

    describe("운영자가 정한 포기 규칙 (2026-10-07)", () => {
      /**
       * 포기하면 그 매물의 결과는 남은 팀의 결정으로 정해진다.
       *  - 남은 한 팀이 입찰하면(금액 무관) 바로 그 팀이 가져간다
       *  - 남은 한 팀도 포기하면 바로 유찰
       *  - 4팀 이상: 2팀이 포기하고 2팀이 경쟁하다 한 팀이 포기하면 남은 팀이 가져간다
       */
      const fourTeams = {
        id: roomId,
        participants: [currentPlayer],
        teams: [
          { id: "team-1", captainId: "captain-1", _count: { members: 2 } },
          { id: "team-2", captainId: "captain-2", _count: { members: 2 } },
          { id: "team-3", captainId: "captain-3", _count: { members: 2 } },
          { id: "team-4", captainId: "captain-4", _count: { members: 2 } },
        ],
      };

      it("남은 한 팀이 입찰하면 바로 낙찰 — 입찰 전에는 기다린다", async () => {
        const state = (service as any).auctionStates.get(roomId);
        await service.foldCurrentItem("captain-2", roomId);
        await service.foldCurrentItem("captain-3", roomId);

        // 아무도 입찰 안 함 → team-1 의 결정을 기다린다
        await expect(service.closeIfOthersFolded(roomId)).resolves.toBe(false);
        expect(state.timerEnd).toBeGreaterThan(Date.now());

        // team-1 이 입찰 (placeBid 가 남기는 상태)
        state.currentHighestBid = 50;
        state.currentHighestBidder = "team-1";
        await expect(service.closeIfOthersFolded(roomId)).resolves.toBe(true);
      });

      it("남은 한 팀도 포기하면 바로 유찰", async () => {
        await service.foldCurrentItem("captain-2", roomId);
        await service.foldCurrentItem("captain-3", roomId);
        const last = await service.foldCurrentItem("captain-1", roomId);

        expect(last.allCaptainsAgreed).toBe(true);
        expect(
          (service as any).auctionStates.get(roomId).currentHighestBidder,
        ).toBeNull(); // 입찰자 없음 → 유찰로 마감된다
      });

      it("4팀: 2팀 포기 후 둘이 경쟁하다 한 팀이 포기하면 남은 팀이 가져간다", async () => {
        prisma.room.findUnique.mockResolvedValue(fourTeams);
        const state = (service as any).auctionStates.get(roomId);

        const f3 = await service.foldCurrentItem("captain-3", roomId);
        const f4 = await service.foldCurrentItem("captain-4", roomId);
        expect(f3.allCaptainsAgreed).toBe(false);
        expect(f4.allCaptainsAgreed).toBe(false);

        // team-1, team-2 경쟁 → team-2 가 최고가
        state.currentHighestBid = 300;
        state.currentHighestBidder = "team-2";
        await expect(service.closeIfOthersFolded(roomId)).resolves.toBe(false);

        // team-1 포기 → 남은 team-2 가 바로 가져간다
        const f1 = await service.foldCurrentItem("captain-1", roomId);
        expect(f1.allCaptainsAgreed).toBe(true);
        expect(state.currentHighestBidder).toBe("team-2");
      });

      it("4팀: 아직 경쟁 팀이 둘 남아 있으면 한 팀 입찰만으로는 끝나지 않는다", async () => {
        prisma.room.findUnique.mockResolvedValue(fourTeams);
        const state = (service as any).auctionStates.get(roomId);
        await service.foldCurrentItem("captain-3", roomId);
        await service.foldCurrentItem("captain-4", roomId);

        state.currentHighestBid = 50;
        state.currentHighestBidder = "team-1";
        // team-2 가 아직 포기하지 않았다
        await expect(service.closeIfOthersFolded(roomId)).resolves.toBe(false);
      });

      it("최고 입찰자는 포기할 수 없다 — 남은 쪽이 포기해야 끝난다", async () => {
        const state = (service as any).auctionStates.get(roomId);
        state.currentHighestBid = 100;
        state.currentHighestBidder = "team-1";
        await expect(
          service.foldCurrentItem("captain-1", roomId),
        ).rejects.toThrow("현재 최고 입찰자는 포기할 수 없습니다");
      });
    });

    describe("포기 뒤의 입찰 (2026-10-06 제보: 상대가 먼저 포기하면 다음 매물로 안 넘어감)", () => {
      it("다른 팀이 모두 포기한 뒤 입찰하면 즉시 마감한다 — 포기 때와 같은 규칙", async () => {
        const state = (service as any).auctionStates.get(roomId);
        // team-2, team-3 이 입찰 전에 포기했고, 이제 team-1 이 입찰했다
        state.skipTeamIds = ["team-2", "team-3"];
        state.currentHighestBid = 100;
        state.currentHighestBidder = "team-1";

        await expect(service.closeIfOthersFolded(roomId)).resolves.toBe(true);
        // 연장된 타이머를 기다리지 않도록 지금으로 당긴다
        expect(state.timerEnd).toBeLessThanOrEqual(Date.now());
      });

      it("아직 포기하지 않은 경쟁 팀이 있으면 마감하지 않는다", async () => {
        const state = (service as any).auctionStates.get(roomId);
        state.skipTeamIds = ["team-2"];
        state.currentHighestBid = 100;
        state.currentHighestBidder = "team-1";
        const before = state.timerEnd;

        await expect(service.closeIfOthersFolded(roomId)).resolves.toBe(false);
        expect(state.timerEnd).toBe(before);
      });

      it("포기한 팀이 없으면 DB 를 보지 않고 일반 입찰로 둔다", async () => {
        const state = (service as any).auctionStates.get(roomId);
        state.currentHighestBidder = "team-1";
        prisma.room.findUnique.mockClear();

        await expect(service.closeIfOthersFolded(roomId)).resolves.toBe(false);
        expect(prisma.room.findUnique).not.toHaveBeenCalled();
      });

      it("만석 팀은 경쟁자로 치지 않는다 — 남은 팀이 만석이면 포기 안 해도 마감", async () => {
        prisma.room.findUnique.mockResolvedValue({
          id: roomId,
          participants: [currentPlayer],
          teams: [
            { id: "team-1", captainId: "captain-1", _count: { members: 2 } },
            { id: "team-2", captainId: "captain-2", _count: { members: 2 } },
            // 만석(롤 5인) — 입찰할 수 없으므로 정족수에서 빠진다
            { id: "team-3", captainId: "captain-3", _count: { members: 5 } },
          ],
        });
        const state = (service as any).auctionStates.get(roomId);
        state.skipTeamIds = ["team-2"];
        state.currentHighestBidder = "team-1";

        await expect(service.closeIfOthersFolded(roomId)).resolves.toBe(true);
      });

      it("상태가 없으면 false (경매 종료 직후 등)", async () => {
        (service as any).auctionStates.delete(roomId);
        await expect(service.closeIfOthersFolded(roomId)).resolves.toBe(false);
      });
    });

    it("입찰자가 있으면 나머지 전원이 포기할 때 즉시 낙찰로 마감한다", async () => {
      const state = (service as any).auctionStates.get(roomId);
      state.currentHighestBid = 300;
      state.currentHighestBidder = "team-1";

      const first = await service.foldCurrentItem("captain-2", roomId);
      expect(first.allCaptainsAgreed).toBe(false);

      const result = await service.foldCurrentItem("captain-3", roomId);

      // 입찰자(team-1)를 제외한 2팀이 전부 포기 → 즉시 마감
      expect(result).toMatchObject({
        voteCount: 2,
        requiredVotes: 2,
        allCaptainsAgreed: true,
      });
      expect(state.timerEnd).toBeLessThanOrEqual(Date.now());
    });

    it("최고 입찰자는 포기할 수 없다", async () => {
      const state = (service as any).auctionStates.get(roomId);
      state.currentHighestBidder = "team-1";

      await expect(
        service.foldCurrentItem("captain-1", roomId),
      ).rejects.toThrow("현재 최고 입찰자는 포기할 수 없습니다.");
    });

    it("포기한 팀은 이번 매물에 입찰할 수 없다", async () => {
      const state = (service as any).auctionStates.get(roomId);
      state.skipTeamIds = ["team-1"];
      prisma.team.findFirst.mockResolvedValue({
        id: "team-1",
        remainingBudget: 1000,
        captain: { username: "captain-1" },
        _count: { members: 2 },
      });

      await expect(service.placeBid("captain-1", roomId, 100)).rejects.toThrow(
        "이번 매물 입찰을 포기했습니다",
      );
    });

    it("만석 팀은 포기 정족수에서 제외된다", async () => {
      prisma.room.findUnique.mockResolvedValue({
        id: roomId,
        participants: [currentPlayer],
        teams: [
          { id: "team-1", captainId: "captain-1", _count: { members: 2 } },
          { id: "team-2", captainId: "captain-2", _count: { members: 2 } },
          // 만석 팀 — 입찰 자체가 불가하므로 포기를 기다리지 않는다
          { id: "team-3", captainId: "captain-3", _count: { members: 5 } },
        ],
      });

      await service.foldCurrentItem("captain-1", roomId);
      const result = await service.foldCurrentItem("captain-2", roomId);

      expect(result).toMatchObject({
        voteCount: 2,
        requiredVotes: 2,
        allCaptainsAgreed: true,
      });
    });

    it("팀장이 아니면 포기할 수 없다", async () => {
      await expect(service.foldCurrentItem("player-1", roomId)).rejects.toThrow(
        "팀장만 입찰을 포기할 수 있습니다.",
      );
    });
  });
});
