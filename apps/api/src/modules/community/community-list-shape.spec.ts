import { ROUTE_ARGS_METADATA } from "@nestjs/common/constants";
import { CommunityController } from "./community.controller";
import {
  CommunityService,
  POST_DETAIL_MAX_COMMENTS,
  POST_DETAIL_MAX_REPLIES,
  POST_LIST_EXCERPT_LENGTH,
  toPostListItem,
} from "./community.service";
import { CLAN_LIST_MAX, ClanService } from "../clan/clan.service";

/**
 * 커뮤니티 목록·상세가 내려보내는 것 (2026-12 전수 점검 M-C1, M-C2, M-C5, M-C6).
 */
describe("커뮤니티 목록·상세의 응답 범위", () => {
  const post = (over: object = {}) => ({
    id: "p1",
    title: "제목",
    content: "가".repeat(1000),
    contentJson: { type: "doc", content: [] },
    isBlinded: false,
    ...over,
  });

  describe("목록에 싣는 글 한 건", () => {
    it("본문은 미리보기만 싣고 리치텍스트 JSON 은 뺀다 (M-C6)", () => {
      const item = toPostListItem(post(), false);

      expect(item.content).toHaveLength(POST_LIST_EXCERPT_LENGTH);
      expect(item.contentJson).toBeNull();
      expect(item.title).toBe("제목");
    });

    it("블라인드된 글은 제목과 본문을 가린다", () => {
      const item = toPostListItem(post({ isBlinded: true }), false);

      expect(item.title).toBe("[블라인드 처리된 게시글]");
      expect(item.content).toBe("");
      expect(item.contentJson).toBeNull();
    });
  });

  it("북마크 목록도 블라인드된 글의 원문을 돌려주지 않는다 (M-C2)", async () => {
    const service = Object.create(CommunityService.prototype) as any;
    service.prisma = {
      postBookmark: {
        findMany: jest.fn(async () => [
          { post: post({ id: "blinded", isBlinded: true }) },
          { post: post({ id: "normal" }) },
        ]),
        count: jest.fn(async () => 2),
      },
    };

    const result = await (service as CommunityService).getUserBookmarks("u1");

    expect(result.posts[0]).toEqual(
      expect.objectContaining({
        id: "blinded",
        title: "[블라인드 처리된 게시글]",
        content: "",
        contentJson: null,
      }),
    );
    expect(result.posts[1].content).toHaveLength(POST_LIST_EXCERPT_LENGTH);
    expect(result.posts[1].contentJson).toBeNull();
  });

  it("글 상세는 삭제된 답글을 읽지 않고, 댓글·답글 수에 상한을 둔다 (M-C1, M-C5)", async () => {
    const findFirst = jest.fn(async () => null);
    const service = Object.create(CommunityService.prototype) as any;
    service.prisma = { post: { findFirst, findUnique: findFirst } };

    await expect(
      (service as CommunityService).getPostById("p1"),
    ).rejects.toThrow("Post not found");

    const comments = (findFirst.mock.calls[0] as any)[0].include.comments;
    expect(comments.where).toEqual({ parentId: null, isDeleted: false });
    expect(comments.take).toBe(POST_DETAIL_MAX_COMMENTS);
    expect(comments.include.replies.where).toEqual({ isDeleted: false });
    expect(comments.include.replies.take).toBe(POST_DETAIL_MAX_REPLIES);
  });

  describe("저장돼 있던 리치텍스트를 내보낼 때 (M-W1)", () => {
    const serve = async (contentJson: unknown) => {
      const service = Object.create(CommunityService.prototype) as any;
      service.prisma = {
        post: {
          findFirst: jest.fn(async () => ({
            id: "p1",
            title: "제목",
            content: "일반 글자 본문",
            contentFormat: "RICHTEXT",
            contentJson,
            isBlinded: false,
            comments: [],
          })),
          update: jest.fn(),
        },
      };
      return (service as CommunityService).getPostById("p1");
    };
    const linkDoc = (attrs: object) => ({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "a", marks: [{ type: "link", attrs }] },
          ],
        },
      ],
    });

    it("검증 전에 저장된 임의 속성은 빼고 내보낸다", async () => {
      const result = (await serve(
        linkDoc({ href: "https://a.com", class: "fixed inset-0 opacity-0" }),
      )) as any;

      expect(result.contentFormat).toBe("RICHTEXT");
      expect(result.contentJson).toEqual(linkDoc({ href: "https://a.com" }));
    });

    it("검증에 걸리는 문서는 일반 글자 본문으로 대신 내보낸다", async () => {
      const result = (await serve({
        type: "doc",
        content: [{ type: "iframe", attrs: { src: "https://evil.example" } }],
      })) as any;

      expect(result.contentFormat).toBe("MARKDOWN");
      expect(result.contentJson).toBeNull();
      expect(result.content).toBe("일반 글자 본문");
    });
  });

  it("댓글 작성에는 전역 한도보다 좁은 요청 제한이 걸려 있다 (M-C5)", () => {
    const limit = Reflect.getMetadata(
      "THROTTLER:LIMITdefault",
      CommunityController.prototype.createComment,
    );
    const ttl = Reflect.getMetadata(
      "THROTTLER:TTLdefault",
      CommunityController.prototype.createComment,
    );

    expect(limit).toBe(10);
    expect(ttl).toBe(60000);
    // 라우트 인자 메타데이터가 있다 = 실제 라우트 핸들러다
    expect(
      Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        CommunityController,
        "createComment",
      ),
    ).toBeDefined();
  });

  it("공개 클랜 목록은 한 번에 읽는 수에 상한이 있다 (M-C6)", async () => {
    const findMany = jest.fn(async () => []);
    const service = Object.create(ClanService.prototype) as any;
    service.prisma = { clan: { findMany } };
    const list = Object.getOwnPropertyNames(ClanService.prototype).find(
      (name) => /^(list|get|find|browse)Clans?$/i.test(name),
    );
    expect(list).toBeDefined();

    await service[list as string]({});

    expect((findMany.mock.calls[0] as any)[0].take).toBe(CLAN_LIST_MAX);
  });
});
