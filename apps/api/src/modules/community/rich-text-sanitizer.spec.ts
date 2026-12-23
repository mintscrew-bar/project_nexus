import {
  sanitizeRichTextDocument,
  sanitizeStoredRichText,
} from "./rich-text-sanitizer";

/**
 * 리치텍스트 검증 (2026-12 전수 점검 M-W1).
 * 편집기가 만드는 문서는 그대로 통과하고, 그 밖의 종류·속성·주소는 걸러진다.
 */
describe("리치텍스트 검증", () => {
  const doc = (...content: object[]) => ({ type: "doc", content });
  const p = (...content: object[]) => ({ type: "paragraph", content });
  const text = (value: string, marks?: object[]) => ({
    type: "text",
    text: value,
    ...(marks ? { marks } : {}),
  });

  it("편집기가 만드는 문서는 그대로 통과한다", () => {
    const input = doc(
      { type: "heading", attrs: { level: 3 }, content: [text("제목")] },
      p(
        text("굵게", [{ type: "bold" }, { type: "underline" }]),
        { type: "hardBreak" },
        text("링크", [{ type: "link", attrs: { href: "https://a.com/x" } }]),
      ),
      {
        type: "bulletList",
        content: [{ type: "listItem", content: [p(text("항목"))] }],
      },
      { type: "codeBlock", attrs: { language: "ts" }, content: [text("x")] },
      { type: "horizontalRule" },
      {
        type: "image",
        attrs: {
          src: "https://cdn.example.com/a.webp",
          alt: "그림",
          title: null,
          width: null,
          height: null,
        },
      },
      { type: "imageSlot", attrs: { name: "a.png", alt: "" } },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableHeader",
                attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null },
                content: [p(text("머리"))],
              },
            ],
          },
        ],
      },
    );

    expect(sanitizeRichTextDocument(input)).toEqual(input);
  });

  it("링크에 붙인 class·target 등은 버리고 주소만 남긴다", () => {
    const result = sanitizeRichTextDocument(
      doc(
        p(
          text("덮개", [
            {
              type: "link",
              attrs: {
                href: "https://evil.example",
                class: "fixed inset-0 opacity-0 z-50",
                target: "_self",
                rel: "",
                onclick: "x()",
              },
            },
          ]),
        ),
      ),
    ) as any;

    expect(result.content[0].content[0].marks).toEqual([
      { type: "link", attrs: { href: "https://evil.example" } },
    ]);
  });

  it.each([
    "javascript:alert(1)",
    "JaVa\tScRiPt:alert(1)",
    " \u0001javascript:alert(1)",
    "data:text/html,<script>1</script>",
    "vbscript:x",
  ])("링크 주소 %j 는 링크만 떼고 글자는 남긴다", (href) => {
    const result = sanitizeRichTextDocument(
      doc(
        p(text("글자", [{ type: "link", attrs: { href } }, { type: "bold" }])),
      ),
    ) as any;

    expect(result.content[0].content[0]).toEqual({
      type: "text",
      text: "글자",
      marks: [{ type: "bold" }],
    });
  });

  it("스킴 없는 주소와 mailto 는 링크로 남는다", () => {
    for (const href of ["/community/1", "example.com/a", "mailto:a@b.c"]) {
      const result = sanitizeRichTextDocument(
        doc(p(text("글자", [{ type: "link", attrs: { href } }]))),
      ) as any;
      expect(result.content[0].content[0].marks[0].attrs.href).toBe(href);
    }
  });

  it.each(["data:image/svg+xml;base64,AAAA", "javascript:1", "", undefined])(
    "이미지 주소 %j 는 거절한다",
    (src) => {
      expect(() =>
        sanitizeRichTextDocument(doc({ type: "image", attrs: { src } })),
      ).toThrow("본문 이미지 주소가 올바르지 않습니다.");
    },
  );

  it("이미지의 모르는 속성(class·style·onerror)은 버린다", () => {
    const result = sanitizeRichTextDocument(
      doc({
        type: "image",
        attrs: {
          src: "https://cdn.example.com/a.webp",
          class: "fixed inset-0",
          style: "position:fixed",
          onerror: "x()",
        },
      }),
    ) as any;

    expect(Object.keys(result.content[0].attrs).sort()).toEqual([
      "alt",
      "height",
      "src",
      "title",
      "width",
    ]);
  });

  it("모르는 노드·마크 종류는 거절한다", () => {
    expect(() =>
      sanitizeRichTextDocument(doc({ type: "iframe", attrs: { src: "x" } })),
    ).toThrow("허용되지 않는 형식");
    expect(() =>
      sanitizeRichTextDocument(doc(p(text("a", [{ type: "textStyle" }])))),
    ).toThrow("허용되지 않는 형식");
    // 객체에 원래 있는 이름(constructor·__proto__)으로 목록 확인을 넘길 수 없다
    expect(() =>
      sanitizeRichTextDocument(doc({ type: "constructor" })),
    ).toThrow("허용되지 않는 형식");
    expect(() =>
      sanitizeRichTextDocument(doc(p(text("a", [{ type: "toString" }])))),
    ).toThrow("허용되지 않는 형식");
  });

  it("문서가 아니거나 안쪽에 doc 이 있으면 거절한다", () => {
    expect(() => sanitizeRichTextDocument({ type: "paragraph" })).toThrow(
      "본문 JSON 형식이 올바르지 않습니다.",
    );
    expect(() => sanitizeRichTextDocument(doc(doc()))).toThrow(
      "허용되지 않는 형식",
    );
    expect(() => sanitizeRichTextDocument([])).toThrow();
  });

  it("지나치게 깊거나 노드가 많은 문서는 거절한다", () => {
    let deep: object = p(text("a"));
    for (let i = 0; i < 60; i++) deep = { type: "blockquote", content: [deep] };
    expect(() => sanitizeRichTextDocument(doc(deep))).toThrow(
      "본문 구조가 너무 복잡합니다.",
    );

    const many = Array.from({ length: 6000 }, () => ({ type: "hardBreak" }));
    expect(() => sanitizeRichTextDocument(doc(p(...many)))).toThrow(
      "본문 구조가 너무 복잡합니다.",
    );
  });

  it("제목 단계·표 칸 속성은 편집기 범위로 맞춘다", () => {
    const result = sanitizeRichTextDocument(
      doc(
        { type: "heading", attrs: { level: 1 }, content: [text("a")] },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  attrs: { colspan: 9999, rowspan: -1, colwidth: "x" },
                },
              ],
            },
          ],
        },
      ),
    ) as any;

    expect(result.content[0].attrs).toEqual({ level: 2 });
    expect(result.content[1].content[0].content[0].attrs).toEqual({
      colspan: 1,
      rowspan: 1,
      colwidth: null,
      align: null,
    });
  });

  it("저장돼 있던 문서가 검증에 걸리면 null 을 돌려준다", () => {
    expect(sanitizeStoredRichText(doc({ type: "iframe" }))).toBeNull();
    expect(sanitizeStoredRichText(null)).toBeNull();
    expect(sanitizeStoredRichText(doc(p(text("a"))))).toEqual(
      doc(p(text("a"))),
    );
  });
});
