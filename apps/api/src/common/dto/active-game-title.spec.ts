import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { isActiveGameTitle } from "./active-game-title";
import { GameScopeQueryDto } from "./game-scope.dto";
import {
  AdminGameQueryDto,
  AdminStatsSeriesQueryDto,
} from "../../modules/admin/dto/admin-query.dto";
import { CreateBoardDto } from "../../modules/board/dto/create-board.dto";
import { UpdateBoardDto } from "../../modules/board/dto/update-board.dto";
import {
  ClanGameQueryDto,
  ListClansQueryDto,
} from "../../modules/clan/dto/clan-query.dto";
import { CreateClanDto } from "../../modules/clan/dto/create-clan.dto";
import {
  LimitQueryDto,
  ListPostsQueryDto,
} from "../../modules/community/dto/community-query.dto";
import { CreatePostDto } from "../../modules/community/dto/create-post.dto";
import { CreateRoomDto } from "../../modules/room/dto/create-room.dto";
import { ListRoomsQueryDto } from "../../modules/room/dto/room-query.dto";
import {
  StartStreamerOAuthDto,
  UpdateStreamerGamesDto,
  UpsertStreamerProfileDto,
} from "../../modules/user/dto/upsert-streamer-profile.dto";

/**
 * 배그 분리 1단계 — 게임을 받는 모든 입력이 배그를 거절한다.
 *
 * 배그는 넥서스에서 빠져 별도 서비스로 간다(2026-12-14 결정). 화면에서 배그를
 * 고르는 길을 막아도 API 에 직접 PUBG 를 보내면 배그 방·클랜·게시글이 다시 생긴다.
 * 그래서 게임을 받는 DTO 를 빠짐없이 표로 두고, 하나라도 PUBG 를 받으면 실패한다.
 * 다른 필수 칸의 오류는 보지 않고 게임 칸의 오류만 본다.
 */
type Case = [
  name: string,
  dto: new () => object,
  field: string,
  rejected: unknown,
  accepted: unknown,
];

const cases: Case[] = [
  ["GameScopeQueryDto", GameScopeQueryDto, "gameTitle", "PUBG", "LOL"],
  ["AdminGameQueryDto", AdminGameQueryDto, "gameTitle", "PUBG", "LOL"],
  [
    "AdminStatsSeriesQueryDto",
    AdminStatsSeriesQueryDto,
    "scope",
    "PUBG",
    "ALL",
  ],
  ["CreateBoardDto", CreateBoardDto, "gameTitle", "PUBG", "LOL"],
  ["UpdateBoardDto", UpdateBoardDto, "gameTitle", "PUBG", "LOL"],
  ["ClanGameQueryDto", ClanGameQueryDto, "gameTitle", "PUBG", "LOL"],
  ["ListClansQueryDto", ListClansQueryDto, "gameTitle", "PUBG", "LOL"],
  ["CreateClanDto", CreateClanDto, "gameTitle", "PUBG", "LOL"],
  ["ListPostsQueryDto", ListPostsQueryDto, "gameTitle", "PUBG", "LOL"],
  ["LimitQueryDto", LimitQueryDto, "gameTitle", "PUBG", "LOL"],
  ["CreatePostDto", CreatePostDto, "gameTitle", "PUBG", "LOL"],
  ["CreateRoomDto", CreateRoomDto, "gameTitle", "PUBG", "LOL"],
  ["ListRoomsQueryDto", ListRoomsQueryDto, "gameTitle", "PUBG", "LOL"],
  [
    "UpsertStreamerProfileDto",
    UpsertStreamerProfileDto,
    "games",
    ["LOL", "PUBG"],
    ["LOL"],
  ],
  [
    "UpdateStreamerGamesDto",
    UpdateStreamerGamesDto,
    "games",
    ["LOL", "PUBG"],
    ["LOL"],
  ],
  ["StartStreamerOAuthDto", StartStreamerOAuthDto, "games", ["PUBG"], ["LOL"]],
];

/** 해당 칸에 걸린 검증 오류만 */
async function fieldErrors(
  dto: new () => object,
  field: string,
  value: unknown,
) {
  const errors = await validate(plainToInstance(dto, { [field]: value }));
  return errors.filter((error) => error.property === field);
}

describe("게임 입력은 롤만 받는다", () => {
  it.each(cases)("%s.%s 는 배그를 거절한다", async (_name, dto, field, bad) => {
    expect((await fieldErrors(dto, field, bad)).length).toBeGreaterThan(0);
  });

  it.each(cases)(
    "%s.%s 는 롤을 받는다",
    async (_name, dto, field, _bad, good) => {
      expect(await fieldErrors(dto, field, good)).toEqual([]);
    },
  );

  it("isActiveGameTitle 은 롤만 참이다", () => {
    expect(isActiveGameTitle("LOL")).toBe(true);
    expect(isActiveGameTitle("PUBG")).toBe(false);
    expect(isActiveGameTitle(undefined)).toBe(false);
  });
});
