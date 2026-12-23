import { BadRequestException } from "@nestjs/common";

/**
 * 커뮤니티 리치텍스트(TipTap JSON) 검증.
 *
 * 예전에는 서버가 `type: "doc"` 과 크기만 봤다. 보기 화면은 JSON 에 든 속성을 그대로
 * 그리므로, 링크에 임의의 `class` 를 넣어 화면 전체를 투명 링크로 덮거나
 * `javascript:` 주소를 심을 수 있었다(2026-12 전수 점검 M-W1).
 *
 * 여기서는 편집기가 실제로 만드는 것만 통과시킨다:
 * - 노드·마크 종류는 아래 목록에 있는 것만. 모르는 종류는 거절한다(조용히 빼면 글이
 *   말없이 줄어든다).
 * - 속성은 종류마다 정해진 것만 남기고 나머지는 버린다 — 버린 속성은 보기 화면이
 *   기본값으로 그린다(링크의 `class`·`target`·`rel` 이 그렇다).
 * - 링크·이미지 주소는 스킴을 확인한다.
 *
 * 목록은 웹의 `components/community/rich-text/extensions.ts` 와 맞춘다. 거기에 노드를
 * 더하면 여기에도 더해야 글이 저장된다.
 */

const INVALID = "본문에 허용되지 않는 형식이 들어 있습니다.";

/** 중첩 깊이·노드 수 상한 — 크기 상한(200KB) 안에서도 깊은 중첩으로 렌더를 무겁게 만들 수 있다 */
const MAX_DEPTH = 40;
const MAX_NODES = 5000;
const MAX_TEXT_ATTR = 300;

type Json = Record<string, unknown>;
type AttrCleaner = (attrs: Json) => Json | undefined;

function isObject(value: unknown): value is Json {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * 목록에 "직접" 들어 있는 이름인지. `in` 이나 `obj[key]` 로 보면 객체에 원래 있는
 * 이름(`constructor`, `toString`)이 목록에 있는 것처럼 통과한다.
 */
function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function shortText(value: unknown): string | null {
  return typeof value === "string" ? value.slice(0, MAX_TEXT_ATTR) : null;
}

function intInRange(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : null;
}

/**
 * 주소의 스킴이 허용 목록에 있는지.
 * 브라우저는 스킴 앞·안의 공백·제어문자를 무시하므로(`java\tscript:`) 먼저 걷어낸다.
 * 스킴이 없는 주소(`/community/1`, `example.com/a`)는 그대로 둔다.
 */
function hasAllowedScheme(url: string, allowed: string[]): boolean {
  const compact = url.replace(/[\u0000-\u0020\u007f-\u009f]/g, "");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  if (!scheme) return true;
  return allowed.includes(scheme[1].toLowerCase());
}

function cleanCell(attrs: Json): Json {
  const colwidth =
    Array.isArray(attrs.colwidth) &&
    attrs.colwidth.length <= 50 &&
    attrs.colwidth.every((w) => intInRange(w, 1, 5000) !== null)
      ? attrs.colwidth
      : null;
  const align =
    attrs.align === "left" ||
    attrs.align === "center" ||
    attrs.align === "right"
      ? attrs.align
      : null;
  return {
    colspan: intInRange(attrs.colspan, 1, 50) ?? 1,
    rowspan: intInRange(attrs.rowspan, 1, 200) ?? 1,
    colwidth,
    align,
  };
}

/** 노드 종류 → 남길 속성. `null` 은 속성이 없는 노드 */
const NODE_ATTRS: Record<string, AttrCleaner | null> = {
  doc: null,
  paragraph: null,
  text: null,
  blockquote: null,
  bulletList: null,
  listItem: null,
  horizontalRule: null,
  hardBreak: null,
  table: null,
  tableRow: null,
  heading: (attrs) => ({ level: attrs.level === 3 ? 3 : 2 }),
  orderedList: (attrs) => ({
    start: intInRange(attrs.start, 0, 1_000_000) ?? 1,
    type:
      typeof attrs.type === "string" && /^[1aAiI]$/.test(attrs.type)
        ? attrs.type
        : null,
  }),
  codeBlock: (attrs) => ({
    language:
      typeof attrs.language === "string" &&
      /^[a-z0-9+#.-]{1,30}$/i.test(attrs.language)
        ? attrs.language
        : null,
  }),
  tableCell: cleanCell,
  tableHeader: cleanCell,
  image: (attrs) => {
    const src = typeof attrs.src === "string" ? attrs.src.trim() : "";
    // `data:`·`javascript:` 등은 받지 않는다. 주소 없는 이미지 노드도 의미가 없다
    if (
      !src ||
      src.length > 2000 ||
      !hasAllowedScheme(src, ["http", "https"])
    ) {
      throw new BadRequestException("본문 이미지 주소가 올바르지 않습니다.");
    }
    return {
      src,
      alt: shortText(attrs.alt),
      title: shortText(attrs.title),
      width: intInRange(attrs.width, 1, 10_000),
      height: intInRange(attrs.height, 1, 10_000),
    };
  },
  // 사진 자리 — 글쓰기에서만 보이는 빈 칸(웹 rich-text/image-slot.ts)
  imageSlot: (attrs) => ({
    name: shortText(attrs.name) ?? "",
    alt: shortText(attrs.alt) ?? "",
  }),
};

/**
 * 마크 종류 → 남길 속성. `undefined` 를 돌려주면 그 마크만 뗀다(글자는 남는다).
 * 링크는 주소만 남긴다 — `class`·`target`·`rel` 은 보기 화면의 기본값을 쓴다.
 */
const MARK_ATTRS: Record<string, AttrCleaner | null> = {
  bold: null,
  italic: null,
  strike: null,
  underline: null,
  code: null,
  link: (attrs) => {
    const href = typeof attrs.href === "string" ? attrs.href.trim() : "";
    if (
      !href ||
      href.length > 2000 ||
      !hasAllowedScheme(href, ["http", "https", "mailto"])
    ) {
      return undefined;
    }
    return { href };
  },
};

function cleanMarks(value: unknown): Json[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > 20) {
    throw new BadRequestException(INVALID);
  }
  const marks: Json[] = [];
  for (const mark of value) {
    if (!isObject(mark) || typeof mark.type !== "string") {
      throw new BadRequestException(INVALID);
    }
    if (!hasOwn(MARK_ATTRS, mark.type)) {
      throw new BadRequestException(INVALID);
    }
    const cleaner = MARK_ATTRS[mark.type];
    if (!cleaner) {
      marks.push({ type: mark.type });
      continue;
    }
    const attrs = cleaner(isObject(mark.attrs) ? mark.attrs : {});
    if (attrs) marks.push({ type: mark.type, attrs });
  }
  return marks.length > 0 ? marks : undefined;
}

function cleanNode(
  value: unknown,
  depth: number,
  counter: { n: number },
): Json {
  if (!isObject(value) || typeof value.type !== "string") {
    throw new BadRequestException(INVALID);
  }
  if (depth > MAX_DEPTH || ++counter.n > MAX_NODES) {
    throw new BadRequestException("본문 구조가 너무 복잡합니다.");
  }
  // 최상위만 doc 이고, 안쪽에는 doc 이 올 수 없다
  if (
    !hasOwn(NODE_ATTRS, value.type) ||
    (value.type === "doc") !== (depth === 0)
  ) {
    throw new BadRequestException(INVALID);
  }

  const node: Json = { type: value.type };

  const cleaner = NODE_ATTRS[value.type];
  if (cleaner) node.attrs = cleaner(isObject(value.attrs) ? value.attrs : {});

  if (value.type === "text") {
    if (typeof value.text !== "string" || value.text.length === 0) {
      throw new BadRequestException(INVALID);
    }
    node.text = value.text;
  } else if (value.content !== undefined && value.content !== null) {
    if (!Array.isArray(value.content)) {
      throw new BadRequestException(INVALID);
    }
    node.content = value.content.map((child) =>
      cleanNode(child, depth + 1, counter),
    );
  }

  const marks = cleanMarks(value.marks);
  if (marks) node.marks = marks;

  return node;
}

/**
 * 리치텍스트 문서를 검증하고, 허용된 것만 담은 새 문서를 돌려준다.
 * 형식이 어긋나면 `BadRequestException`.
 */
export function sanitizeRichTextDocument(value: unknown): Json {
  if (!isObject(value) || value.type !== "doc") {
    throw new BadRequestException("본문 JSON 형식이 올바르지 않습니다.");
  }
  return cleanNode(value, 0, { n: 0 });
}

/**
 * 저장돼 있던 문서를 내보낼 때 쓰는 판 — 검증에 걸리면 `null`.
 * 검증을 넣기 전에 저장된 글에도 같은 기준을 적용하려는 것이다. 걸린 글은 호출부가
 * 일반 글자 본문으로 대신 보여 준다.
 */
export function sanitizeStoredRichText(value: unknown): Json | null {
  try {
    return sanitizeRichTextDocument(value);
  } catch {
    return null;
  }
}
