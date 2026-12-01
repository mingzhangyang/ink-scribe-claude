import { parseContentLines, splitHighlights } from "./content.ts";
import type { EditorialDocument } from "./editorial.ts";
import { composeSection, EDITORIAL_ANNOTATION_WARNING, editorialSourceIssues, restrictGeneratedPresentation, isSectionPresentation, isCardColumns, LAYOUT_PRESENTATIONS, SECTION_PRESENTATIONS, validTitleAccent, type CardColumns, type SectionPresentation } from "./editorial-composition.ts";
import type { NoteStyle } from "./options.ts";
import { normalizeDoodleSpec, type DoodleSpec, type NormalizeResult } from "./doodle.ts";
import { validDiagramBlocks, type DiagramBlock } from "./diagram.ts";
import { cleanText, detectLanguage } from "./text.ts";
import { DOODLE_THEMES, inferDoodleTheme, type DoodleTheme } from "./themes.ts";

export type NoteCue = {
  keyword: string;
  note: string;
};

export type NoteSection = {
  heading?: string;
  content: string;
  highlights: string[];
  /** Optional semantic layout hint; unsupported layouts retain the original prose. */
  presentation?: SectionPresentation;
  /** E4 explicit card grid width; omitted means automatic. */
  cardColumns?: CardColumns;
  /** Editor-only raw field, preserved by local drafts; publishing normalization ignores it. */
  highlightInput?: string;
};

export type NoteStructure = {
  /** E5 local runtime shell. Native content is authoritative; no duplicate body. Never accepted by the v1 publication schema. */
  editorialDocument?: EditorialDocument;
  title: string;
  /** Exact, unique substring of title used for editorial accent color. */
  titleAccent?: string;
  date?: string;
  cues: NoteCue[];
  sections: NoteSection[];
  /** Optional flow content; absent in all legacy notes. */
  diagrams?: DiagramBlock[];
  doodlePrompt?: string;
  /** 从内置插图库中选择的主题；由模型给出或根据 doodlePrompt 推断。 */
  doodleTheme?: DoodleTheme;
  doodleSpec?: DoodleSpec;
  summary: string;
};

/** 笔记正文的主要语言：标题、正文与总结。 */
export function noteLanguage(note: NoteStructure): "zh" | "en" {
  return note.editorialDocument?.language ?? detectLanguage([note.title, note.summary, ...note.sections.map((s) => s.content)].join("\n"));
}

/** Note-facing labels are keyed by the note's language, never by the viewer's UI preference. */
export const NOTE_LABELS = {
  zh: { cues: "线索", summary: "总结", notes: "笔记", topic: "主题", date: "日期", keywords: "关键词" },
  en: { cues: "Cues", summary: "Summary", notes: "Notes", topic: "Topic", date: "Date", keywords: "Keywords" },
} as const;

export const NOTE_LIMITS = {
  title: 60,
  date: 40,
  maxCues: 8,
  cueKeyword: 24,
  cueNote: 120,
  maxSections: 6,
  heading: 50,
  content: 900,
  maxHighlights: 5,
  highlight: 60,
  summary: 400,
  doodlePrompt: 160,
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * 重点词必须能在画布上标出：出现在某一行正文中（不含列表符号），且至少有一处没有被更早的重点词覆盖。
 * 规则与渲染器、发布校验一致，因此整理结果可以直接发布。大小写不同的匹配会被替换为正文中的实际写法；
 * 无法标出的重点词会被丢弃。
 */
function matchHighlights(rawHighlights: unknown, content: string): { highlights: string[]; dropped: number } {
  if (!Array.isArray(rawHighlights)) return { highlights: [], dropped: 0 };
  const lines = parseContentLines(content).flatMap((line) => (line.kind === "gap" ? [] : [line.text]));
  const seen = new Set<string>();
  const highlights: string[] = [];
  let dropped = 0;
  for (const item of rawHighlights) {
    const phrase = cleanText(item, NOTE_LIMITS.highlight);
    if (!phrase || phrase.endsWith("…")) {
      if (phrase) dropped++;
      continue;
    }
    const pattern = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu");
    const actual = lines.map((line) => line.match(pattern)?.[0]).find((match) => match !== undefined);
    if (actual === undefined) {
      dropped++;
      continue;
    }
    if (seen.has(actual)) continue;
    // Earlier highlights keep overlapping matches, so a phrase found only inside them would never show.
    const candidate = [...highlights, actual];
    if (!lines.some((line) => splitHighlights(line, candidate).some((run) => run.highlight === highlights.length))) {
      dropped++;
      continue;
    }
    seen.add(actual);
    highlights.push(actual);
    if (highlights.length >= NOTE_LIMITS.maxHighlights) break;
  }
  return { highlights, dropped };
}

function normalizeCue(item: unknown): NoteCue | undefined {
  if (typeof item === "string") {
    const [keyword, ...rest] = item.split(/[:：]/);
    const cue = { keyword: cleanText(keyword, NOTE_LIMITS.cueKeyword), note: cleanText(rest.join("："), NOTE_LIMITS.cueNote) };
    return cue.keyword ? cue : undefined;
  }
  if (!isRecord(item)) return undefined;
  const keyword = cleanText(item.keyword ?? item.cue ?? item.term, NOTE_LIMITS.cueKeyword);
  if (!keyword) return undefined;
  return { keyword, note: cleanText(item.note ?? item.explanation ?? "", NOTE_LIMITS.cueNote) };
}

function normalizeSection(item: unknown, warnings: string[]): NoteSection | undefined {
  if (typeof item === "string") {
    const content = cleanText(item, NOTE_LIMITS.content, { multiline: true });
    return content ? { content, highlights: [] } : undefined;
  }
  if (!isRecord(item)) return undefined;
  const content = cleanText(item.content ?? item.text, NOTE_LIMITS.content, { multiline: true });
  if (!content) return undefined;
  const heading = cleanText(item.heading ?? item.title, NOTE_LIMITS.heading);
  const { highlights, dropped } = matchHighlights(item.highlights, content);
  if (dropped > 0) warnings.push(`丢弃了 ${dropped} 个无法在正文中标出的重点词`);
  const section: NoteSection = heading ? { heading, content, highlights } : { content, highlights };
  if (item.presentation !== undefined) {
    if (isSectionPresentation(item.presentation) && composeSection(section, item.presentation)) section.presentation = item.presentation;
    else warnings.push(EDITORIAL_ANNOTATION_WARNING + ": invalid section presentation");
  }
  if (item.cardColumns !== undefined) {
    if (section.presentation === "card-grid" && isCardColumns(item.cardColumns)) section.cardColumns = item.cardColumns;
    else warnings.push(EDITORIAL_ANNOTATION_WARNING + ": invalid card columns");
  }
  return section;
}

/**
 * 校验并规范化模型输出（或客户端导入的数据）。
 * 返回值只包含契约中声明的字段；字符串经过清理与长度限制。
 */
export function normalizeNoteStructure(input: unknown): NormalizeResult<NoteStructure> {
  if (!isRecord(input)) return { ok: false, errors: ["根节点必须是 JSON 对象"] };

  const errors: string[] = [];
  const warnings: string[] = [];

  const title = cleanText(input.title, NOTE_LIMITS.title);
  if (!title) errors.push("缺少 title");

  const rawSections = input.sections;
  if (!Array.isArray(rawSections)) errors.push("sections 必须是数组");
  const sections = (Array.isArray(rawSections) ? rawSections : [])
    .map((item) => normalizeSection(item, warnings))
    .filter((s): s is NoteSection => s !== undefined);
  if (Array.isArray(rawSections) && sections.length === 0) errors.push("sections 中没有有效段落");
  if (sections.length > NOTE_LIMITS.maxSections) warnings.push(`段落超过 ${NOTE_LIMITS.maxSections} 个，已截断`);

  const cues = (Array.isArray(input.cues) ? input.cues : [])
    .map(normalizeCue)
    .filter((c): c is NoteCue => c !== undefined)
    .slice(0, NOTE_LIMITS.maxCues);

  const summary = cleanText(input.summary, NOTE_LIMITS.summary, { multiline: true });
  if (!summary) warnings.push("缺少 summary");

  if (errors.length > 0) return { ok: false, errors };

  const note: NoteStructure = {
    title,
    cues,
    sections: sections.slice(0, NOTE_LIMITS.maxSections),
    summary,
  };

  if (input.titleAccent !== undefined) {
    if (validTitleAccent(note.title, input.titleAccent)) note.titleAccent = input.titleAccent;
    else warnings.push(EDITORIAL_ANNOTATION_WARNING + ": invalid title accent");
  }

  if (input.diagrams !== undefined) {
    if (validDiagramBlocks(input.diagrams, note.sections.length)) note.diagrams = input.diagrams;
    else warnings.push("diagrams 不合法，已忽略");
  }

  const date = cleanText(input.date, NOTE_LIMITS.date);
  if (date) note.date = date;

  const doodlePrompt = cleanText(input.doodlePrompt, NOTE_LIMITS.doodlePrompt);
  if (doodlePrompt) note.doodlePrompt = doodlePrompt;

  const theme = input.doodleTheme;
  if (typeof theme === "string" && (DOODLE_THEMES as readonly string[]).includes(theme)) {
    note.doodleTheme = theme as DoodleTheme;
  } else {
    const inferred = inferDoodleTheme(`${doodlePrompt} ${title}`);
    if (inferred) note.doodleTheme = inferred;
  }

  if (input.doodleSpec !== undefined && input.doodleSpec !== null) {
    const spec = normalizeDoodleSpec(input.doodleSpec);
    if (spec.ok) note.doodleSpec = spec.value;
    else warnings.push("doodleSpec 不合法，已忽略");
  }

  return { ok: true, value: note, warnings };
}

/** Shared trust boundary for both Worker generation and client responses.
 * Validate source evidence before dropping an incompatible visual hint.
 * Drafts and manually authored publications deliberately use other guards. */
export function normalizeGeneratedNote(raw: unknown, source: string, style: NoteStyle): NormalizeResult<NoteStructure> {
  const normalized = normalizeNoteStructure(raw);
  if (!normalized.ok) return normalized;
  const errors = [
    ...normalized.warnings.filter(warning => warning.startsWith(EDITORIAL_ANNOTATION_WARNING)),
    ...editorialSourceIssues(normalized.value, source),
  ];
  if (errors.length) return { ok: false, errors };
  return { ...normalized, value: restrictGeneratedPresentation(normalized.value, style) };
}

/** 提供给 Workers AI JSON 模式的 Schema。doodleSpec 由 /api/doodle 单独生成，不在此处要求。 */
export const NOTE_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "笔记标题，简短有力" },
    date: { type: "string", description: "原文中明确出现的日期；没有则省略" },
    cues: {
      type: "array",
      maxItems: NOTE_LIMITS.maxCues,
      items: {
        type: "object",
        properties: {
          keyword: { type: "string" },
          note: { type: "string" },
        },
        required: ["keyword", "note"],
      },
    },
    sections: {
      type: "array",
      minItems: 1,
      maxItems: NOTE_LIMITS.maxSections,
      items: {
        type: "object",
        properties: {
          heading: { type: "string" },
          content: { type: "string" },
          highlights: { type: "array", maxItems: NOTE_LIMITS.maxHighlights, items: { type: "string" } },
        },
        required: ["heading", "content", "highlights"],
      },
    },
    summary: { type: "string" },
    doodlePrompt: { type: "string" },
    doodleTheme: { type: "string", enum: [...DOODLE_THEMES] },
  },
  required: ["title", "cues", "sections", "summary", "doodlePrompt", "doodleTheme"],
} as const;

/** Same canonical note fields with the full optional semantic vocabulary. */
export const EDITORIAL_NOTE_JSON_SCHEMA = {
  ...NOTE_JSON_SCHEMA,
  properties: {
    ...NOTE_JSON_SCHEMA.properties,
    titleAccent: { type: "string", description: "Optional exact unique substring of title, not the whole title" },
    sections: {
      ...NOTE_JSON_SCHEMA.properties.sections,
      items: {
        ...NOTE_JSON_SCHEMA.properties.sections.items,
        properties: {
          ...NOTE_JSON_SCHEMA.properties.sections.items.properties,
          presentation: { type: "string", enum: [...SECTION_PRESENTATIONS] },
        },
      },
    },
  },
} as const;

/** Optional semantic fields in all generation styles; constrain role enums
 * to the requested layout. Publication contracts remain unchanged. */
export function structureSchemaForStyle(style: NoteStyle) {
  if (style === "editorial") return EDITORIAL_NOTE_JSON_SCHEMA;
  const schema = EDITORIAL_NOTE_JSON_SCHEMA;
  return {
    ...schema,
    properties: {
      ...schema.properties,
      sections: {
        ...schema.properties.sections,
        items: {
          ...schema.properties.sections.items,
          properties: {
            ...schema.properties.sections.items.properties,
            presentation: { type: "string", enum: [...LAYOUT_PRESENTATIONS[style]] },
          },
        },
      },
    },
  };
}
