import { composeSection, isCardColumns, validTitleAccent } from "./editorial-composition.ts";
import { DIAGRAM_LIMITS, validDiagramBlocks, type DiagramBlock } from "./diagram.ts";
import { NOTE_LABELS, NOTE_LIMITS, noteLanguage, type NoteStructure } from "./note.ts";
import { charLength } from "./text.ts";

/**
 * E1: independent, versioned editorial content contract. Layout and theme are
 * separate from content. Existing NoteStructure remains the source of truth
 * for notebook drafts and v1 publications; native blocks remain authoritative
 * for native documents in every visual layout.
 */
export const EDITORIAL_SCHEMA_VERSION = 1 as const;
export const EDITORIAL_LIMITS = {
  rootBlocks: 24, totalBlocks: 64, columnBlocks: 6, totalText: 24000,
  heading: 120, body: 900, cardBody: 600, short: 120, cards: 8,
} as const;

/** Agent-facing explanation of the native block contract (not v1 presentation roles). */
export const V2_BLOCK_TITLE_GUIDANCE = {
  zh: "只有 hero、section-header、card-grid、callout 接受块级 title：hero 必填，为 1–8 个 text/tone 分段（tone 可省略，或为 ink/accent）；section-header 必填字符串；card-grid、callout 的 title 为可选字符串。steps、comparison、card-grid 的条目标题使用 items[].title，metrics 使用 items[].label。其他模块需要章节标题时，在前面插入 section-header，不要添加 title。v2 双栏使用 columns、ratio（equal / 1:2 / 2:1）和包含两组叶子模块的 columns 数组；intro、columns-1-2、columns-2-1 仅为 v1 presentation 标注，不是 v2 block 类型。契约外字段返回 HTTP 422（UNKNOWN_FIELD），按 error.issues 中的 path、code、message 修正，不会静默丢弃。",
  en: "Only hero, section-header, card-grid and callout accept block-level title: hero requires 1–8 text/tone runs (tone is optional: ink or accent); section-header requires a string; card-grid and callout accept an optional string. Use items[].title for individual steps, comparison items and cards, and items[].label for metrics. Insert a section-header before any other block that needs a section heading; do not add title to that block. V2 columns use type columns, ratio (equal / 1:2 / 2:1), and a columns array containing two arrays of leaf blocks. intro, columns-1-2 and columns-2-1 are v1 presentation roles, not v2 block types. Unknown fields return HTTP 422 (UNKNOWN_FIELD); correct them using path, code and message in error.issues. They are never silently dropped.",
} as const;

type BlockBase = { id: string };
export type TitleRun = { text: string; tone?: "ink" | "accent" };
export type HeroBlock = BlockBase & {
  type: "hero"; title: TitleRun[]; eyebrow?: string; subtitle?: string; date?: string;
};
export type EditorialCard = { title: string; body: string; eyebrow?: string };
export type SectionHeaderBlock = BlockBase & {
  type: "section-header"; title: string; number?: string; eyebrow?: string;
};
export type ParagraphBlock = BlockBase & { type: "paragraph"; text: string; highlights?: string[] };
export type CardGridBlock = BlockBase & { type: "card-grid"; columns: 2 | 3 | 4; title?: string; items: EditorialCard[] };
export type StepsBlock = BlockBase & { type: "steps"; items: EditorialCard[] };
export type MetricsBlock = BlockBase & {
  type: "metrics"; items: { value: string; label: string; detail?: string }[];
};
export type CalloutBlock = BlockBase & { type: "callout"; title?: string; text: string; tone?: "neutral" | "accent" | "contrast" };
export type ComparisonBlock = BlockBase & { type: "comparison"; items: [EditorialCard, EditorialCard] };
export type QuoteBlock = BlockBase & { type: "quote"; text: string; attribution?: string };
/** Reuses the existing validated diagram contract. afterSection is legacy metadata,
 * not a placement instruction here: block order determines its position. */
export type EditorialDiagramBlock = BlockBase & { type: "diagram"; diagram: DiagramBlock };
export type DividerBlock = BlockBase & { type: "divider" };
export type EditorialLeaf = SectionHeaderBlock | ParagraphBlock | CardGridBlock | StepsBlock
  | MetricsBlock | CalloutBlock | ComparisonBlock | QuoteBlock | EditorialDiagramBlock | DividerBlock;
export type ColumnsBlock = BlockBase & {
  type: "columns"; ratio: "equal" | "1:2" | "2:1"; columns: [EditorialLeaf[], EditorialLeaf[]];
};
export type EditorialBlock = HeroBlock | EditorialLeaf | ColumnsBlock;
export type EditorialDocument = {
  kind: "editorial"; schemaVersion: typeof EDITORIAL_SCHEMA_VERSION; language: "zh" | "en";
  blocks: EditorialBlock[];
};

type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};
const only = (value: RecordValue, keys: readonly string[]) => Object.keys(value).every((key) => keys.includes(key));
const choice = (value: unknown, choices: readonly unknown[]) => choices.includes(value);
const list = (value: unknown, min: number, max: number, check: (item: unknown) => boolean): boolean =>
  Array.isArray(value) && value.length >= min && value.length <= max && Array.from(value).every(check);

/**
 * Strict, non-lossy guard at the untrusted JSON boundary. No HTML, CSS, URL or
 * script fields; display strings are always rendered as text. No recursive
 * containers, unbounded arrays, duplicate block IDs, or silently dropped data.
 * Empty display strings are allowed for in-progress editing.
 */
export function isEditorialDocument(value: unknown): value is EditorialDocument {
  if (!record(value) || !only(value, ["kind", "schemaVersion", "language", "blocks"])
    || value.kind !== "editorial" || value.schemaVersion !== EDITORIAL_SCHEMA_VERSION
    || !choice(value.language, ["zh", "en"]) || !Array.isArray(value.blocks)
    || value.blocks.length < 1 || value.blocks.length > EDITORIAL_LIMITS.rootBlocks) return false;

  let blocks = 0, chars = 0, diagrams = 0;
  const ids = new Set<string>();
  const text = (input: unknown, max: number): input is string => {
    if (typeof input !== "string" || input.length > max * 2
      || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/.test(input)) return false;
    const length = charLength(input);
    chars += length;
    return length <= max && chars <= EDITORIAL_LIMITS.totalText;
  };
  const optionalText = (input: unknown, max: number) => input === undefined || text(input, max);
  const base = (input: RecordValue, keys: readonly string[]) => {
    if (++blocks > EDITORIAL_LIMITS.totalBlocks || typeof input.id !== "string"
      || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(input.id) || ids.has(input.id)
      || !only(input, ["type", "id", ...keys])) return false;
    ids.add(input.id);
    return true;
  };
  const card = (input: unknown) => record(input) && only(input, ["title", "body", "eyebrow"])
    && text(input.title, EDITORIAL_LIMITS.heading) && text(input.body, EDITORIAL_LIMITS.cardBody)
    && optionalText(input.eyebrow, EDITORIAL_LIMITS.short);
  const hero = (input: RecordValue) => input.type === "hero"
    && base(input, ["title", "eyebrow", "subtitle", "date"])
    && list(input.title, 1, 8, (run) => record(run) && only(run, ["text", "tone"])
      && text(run.text, EDITORIAL_LIMITS.heading) && (run.tone === undefined || choice(run.tone, ["ink", "accent"])))
    && optionalText(input.eyebrow, EDITORIAL_LIMITS.short)
    && optionalText(input.subtitle, EDITORIAL_LIMITS.heading)
    && optionalText(input.date, EDITORIAL_LIMITS.short);
  const leaf = (input: unknown): boolean => {
    if (!record(input)) return false;
    switch (input.type) {
      case "section-header":
        return base(input, ["title", "number", "eyebrow"]) && text(input.title, EDITORIAL_LIMITS.heading)
          && optionalText(input.number, 16) && optionalText(input.eyebrow, EDITORIAL_LIMITS.short);
      case "paragraph":
        return base(input, ["text", "highlights"]) && text(input.text, EDITORIAL_LIMITS.body)
          && (input.highlights === undefined || list(input.highlights, 0, NOTE_LIMITS.maxHighlights,
            (highlight) => text(highlight, NOTE_LIMITS.highlight)));
      case "card-grid":
        return base(input, ["columns", "title", "items"]) && choice(input.columns, [2, 3, 4])
          && optionalText(input.title, EDITORIAL_LIMITS.heading)
          && list(input.items, 1, EDITORIAL_LIMITS.cards, card);
      case "steps":
        return base(input, ["items"]) && list(input.items, 1, EDITORIAL_LIMITS.cards, card);
      case "metrics":
        return base(input, ["items"]) && list(input.items, 1, 4, (item) => record(item)
          && only(item, ["value", "label", "detail"]) && text(item.value, 32)
          && text(item.label, EDITORIAL_LIMITS.short) && optionalText(item.detail, EDITORIAL_LIMITS.cardBody));
      case "callout":
        return base(input, ["title", "text", "tone"]) && optionalText(input.title, EDITORIAL_LIMITS.heading)
          && text(input.text, EDITORIAL_LIMITS.body)
          && (input.tone === undefined || choice(input.tone, ["neutral", "accent", "contrast"]));
      case "comparison":
        return base(input, ["items"]) && list(input.items, 2, 2, card);
      case "quote":
        return base(input, ["text", "attribution"]) && text(input.text, EDITORIAL_LIMITS.body)
          && optionalText(input.attribution, EDITORIAL_LIMITS.short);
      case "diagram": {
        const candidates = [input.diagram];
        return base(input, ["diagram"]) && ++diagrams <= DIAGRAM_LIMITS.maxBlocks
          && validDiagramBlocks(candidates, NOTE_LIMITS.maxSections)
          // Count only authored display text, not generated template labels or metadata.
          && candidates.every((diagram) => optionalText(diagram.caption, DIAGRAM_LIMITS.maxCaption)
            && (diagram.primitives ?? []).every((primitive) => {
              switch (primitive.type) {
                case "label":
                  return text(primitive.text, DIAGRAM_LIMITS.maxLabel);
                case "line":
                case "arrow":
                case "arc":
                  return optionalText(primitive.label, DIAGRAM_LIMITS.maxLabel);
                default:
                  return true;
              }
            }));
      }
      case "divider":
        return base(input, []);
      default:
        return false;
    }
  };

  const [first, ...rest] = value.blocks;
  if (!record(first) || !hero(first)) return false;
  return rest.every((block) => {
    if (record(block) && block.type === "columns") {
      return base(block, ["ratio", "columns"]) && choice(block.ratio, ["equal", "1:2", "2:1"])
        && list(block.columns, 2, 2, (column) => list(column, 1, EDITORIAL_LIMITS.columnBlocks, leaf));
    }
    return leaf(block);
  });
}

/** Translate a valid layout annotation into native editorial blocks. The
 * source section is unchanged; invalid/unfinished edits use a paragraph. */
export function editorialSectionBlock(section: NoteStructure["sections"][number], index: number): EditorialLeaf | ColumnsBlock {
  const id = "legacy-paragraph-" + index;
  const paragraph: ParagraphBlock = { id, type: "paragraph", text: section.content, highlights: [...section.highlights] };
  const composition = composeSection(section, section.presentation);
  if (!composition) return paragraph;
  switch (composition.type) {
    case "paragraph": return paragraph;
    case "columns":
    case "intro":
      return { id, type: "columns", ratio: composition.ratio, columns: [
        [composition.type === "intro"
          ? { id: id + "-left", type: "callout", tone: "accent", text: composition.parts[0] }
          : { id: id + "-left", type: "paragraph", text: composition.parts[0] }],
        [{ id: id + "-right", type: "paragraph", text: composition.parts[1] }],
      ] };
    case "card-grid": return { id, type: "card-grid", columns: isCardColumns(section.cardColumns) ? section.cardColumns : composition.items.length === 2 ? 2 : composition.items.length === 3 ? 3 : 4, items: composition.items };
    case "steps": return { id, type: "steps", items: composition.items };
    case "metrics": return { id, type: "metrics", items: composition.items };
    case "comparison": return { id, type: "comparison", items: [composition.items[0], composition.items[1]] };
    case "callout": return { id, type: "callout", text: composition.text, tone: "neutral" };
    case "quote": return { id, type: "quote", text: composition.text };
  }
}

function heroTitle(note: NoteStructure): TitleRun[] {
  if (!validTitleAccent(note.title, note.titleAccent)) return [{ text: note.title }];
  const at = note.title.indexOf(note.titleAccent);
  const runs: TitleRun[] = [];
  if (at) runs.push({ text: note.title.slice(0, at) });
  runs.push({ text: note.titleAccent, tone: "accent" });
  const after = note.title.slice(at + note.titleAccent.length);
  if (after) runs.push({ text: after });
  return runs;
}

/**
 * Lossless, deterministic view projection of existing notebook content.
 * Never infers data, steps or comparisons from arbitrary text. Preserve the
 * original diagram reference so pending diagram-editor state keeps working.
 * Doodles/stickers/appearance remain owned by the surrounding NotePage.
 */
export function editorialFromNote(note: NoteStructure): EditorialDocument {
  const language = noteLanguage(note);
  const labels = NOTE_LABELS[language];
  const blocks: EditorialBlock[] = [{
    id: "legacy-hero", type: "hero", title: heroTitle(note),
    ...(note.date ? { date: note.date } : {}),
  }];
  if (note.cues.length) {
    blocks.push({
      id: "legacy-cues", type: "card-grid", columns: 2, title: labels.cues,
      items: note.cues.map((cue) => ({ title: cue.keyword, body: cue.note })),
    });
  }
  let number = 0;
  note.sections.forEach((section, index) => {
    if (section.heading) blocks.push({
      id: "legacy-heading-" + index, type: "section-header", title: section.heading,
      number: String(++number).padStart(2, "0"),
    });
    blocks.push(editorialSectionBlock(section, index));
    note.diagrams?.forEach((diagram, diagramIndex) => {
      if (diagram.afterSection === index) blocks.push({
        id: "legacy-diagram-" + diagramIndex, type: "diagram", diagram,
      });
    });
  });
  if (note.summary) blocks.push({ id: "legacy-summary", type: "callout", tone: "contrast", title: labels.summary, text: note.summary });
  return { kind: "editorial", schemaVersion: EDITORIAL_SCHEMA_VERSION, language, blocks };
}
