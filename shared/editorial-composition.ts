import { parseContentLines } from "./content.ts";
import type { NoteSection, NoteStructure } from "./note.ts";
import type { NoteStyle } from "./options.ts";
import { charLength, normalizeLineBreaks } from "./text.ts";

/**
 * E3 annotations describe the presentation of existing note content. No
 * independent copy of the text, pixel coordinates, arbitrary styles or URLs.
 * The note remains canonical for editing, drafts and v1 publications.
 */
export const SECTION_PRESENTATIONS = [
  "paragraph", "columns", "columns-1-2", "columns-2-1", "intro",
  "card-grid", "steps", "metrics", "comparison", "callout", "quote",
] as const;
export type SectionPresentation = (typeof SECTION_PRESENTATIONS)[number];

/** One vocabulary with distinct layout budgets. Shared by generation,
 * the inspector and the canvas; preserve Cornell's learning structure. */
const CORNELL_PRESENTATIONS = ["paragraph", "steps", "metrics", "callout", "quote"] as const;
const JOURNAL_PRESENTATIONS = [...CORNELL_PRESENTATIONS, "card-grid", "comparison"] as const;
export const LAYOUT_PRESENTATIONS: Record<NoteStyle, readonly SectionPresentation[]> = {
  "hybrid-cornell": CORNELL_PRESENTATIONS,
  "classic-cornell": CORNELL_PRESENTATIONS,
  "free-journal": JOURNAL_PRESENTATIONS,
  minimal: [...JOURNAL_PRESENTATIONS, "columns", "columns-1-2", "columns-2-1"],
  editorial: SECTION_PRESENTATIONS,
};
export function allowsPresentation(style: NoteStyle, value: unknown): value is SectionPresentation {
  return isSectionPresentation(value) && LAYOUT_PRESENTATIONS[style].includes(value);
}

/** Out-of-budget generated hints degrade to prose without rewriting content.
 * Saved hints are never mutated when switching layouts. */
export function restrictGeneratedPresentation(note: NoteStructure, style: NoteStyle): NoteStructure {
  const sections = note.sections.map(section => {
    if (section.presentation === undefined || allowsPresentation(style, section.presentation)) return section;
    const { presentation: _presentation, cardColumns: _columns, ...plain } = section;
    return plain;
  });
  return sections.every((section, i) => section === note.sections[i]) ? note : { ...note, sections };
}
export type CardColumns = 2 | 3 | 4;
export function isCardColumns(value: unknown): value is CardColumns { return value === 2 || value === 3 || value === 4; }
export const EDITORIAL_ANNOTATION_WARNING = "EDITORIAL_PRESENTATION_INVALID";

export type LabelBody = { title: string; body: string };
export type SectionComposition =
  | { type: "paragraph" }
  | { type: "columns" | "intro"; ratio: "equal" | "1:2" | "2:1"; parts: [string, string] }
  | { type: "card-grid" | "steps" | "comparison"; items: LabelBody[] }
  | { type: "metrics"; items: { label: string; value: string }[] }
  | { type: "callout" | "quote"; text: string };

export function isSectionPresentation(value: unknown): value is SectionPresentation {
  return (SECTION_PRESENTATIONS as readonly unknown[]).includes(value);
}

export function validTitleAccent(title: string, accent: unknown): accent is string {
  return typeof accent === "string" && !!accent.trim() && accent === accent.trim()
    && accent !== title && title.includes(accent) && title.indexOf(accent) === title.lastIndexOf(accent)
    && !/[\r\n]/.test(accent);
}

function pair(text: string): LabelBody | null {
  const separator = text.search(/[:：]/);
  if (separator < 1) return null;
  const title = text.slice(0, separator).trim();
  const body = text.slice(separator + 1).trim();
  if (!title || !body || charLength(title) > 120 || charLength(body) > 600) return null;
  return { title, body };
}

/** Only an explicit compact numerical display value, never a calculated value.
 * Permits signs, digits, decimals, grouping, percent and ordinary unit text.
 * The original value is displayed verbatim; no numerical conversion is done. */
function metricPair(text: string): { label: string; value: string } | null {
  const item = pair(text);
  if (!item || charLength(item.body) > 32
    || !/^[≈~<>≤≥+−-]?\s*[$€£¥￥]?\s*\d[\d,.]*(?:\s*(?:[%％°℃℉]|[\p{L}]+|\/|²|³|µ|μ)){0,5}$/u.test(item.body)) return null;
  return { label: item.title, value: item.body };
}

/** A malformed annotation never hides or discards content: caller falls back
 * to the normal paragraph. Specialized cards have their own visual emphasis;
 * keep existing inline highlights by refusing to transform highlighted text. */
export function composeSection(section: Pick<NoteSection, "content" | "highlights">, presentation: unknown): SectionComposition | null {
  if (!isSectionPresentation(presentation)) return null;
  if (presentation === "paragraph") return { type: "paragraph" };
  const text = section.content;
  if (!text.trim() || charLength(text) > 900 || section.highlights.length) return null;

  if (presentation === "columns" || presentation === "columns-1-2"
    || presentation === "columns-2-1" || presentation === "intro") {
    const parts = text.split(/\n[ \t]*\n/);
    if (parts.length !== 2 || parts.some((part) => !part.trim())) return null;
    return { type: presentation === "intro" ? "intro" : "columns",
      ratio: presentation === "intro" || presentation === "columns-1-2" ? "1:2"
        : presentation === "columns-2-1" ? "2:1" : "equal",
      parts: [parts[0], parts[1]] };
  }

  const lines = parseContentLines(text);
  if (presentation === "callout" || presentation === "quote") {
    // Do not turn a list into a quotation or hide list markers in a callout.
    if (lines.length !== 1 || lines[0].kind !== "text") return null;
    return { type: presentation, text };
  }
  if (lines.length < 2 || lines.some((line) => line.kind === "gap")) return null;
  if (presentation === "steps") {
    if (lines.length > 8 || lines.some((line, i) => line.kind !== "numbered" || Number(line.marker) !== i + 1)) return null;
  } else if (lines.some((line) => line.kind !== "text" && line.kind !== "bullet")) return null;

  if (presentation === "metrics") {
    if (lines.length > 4) return null;
    const items = lines.map((line) => line.kind === "gap" ? null : metricPair(line.text));
    if (!items.every((item): item is NonNullable<typeof item> => item !== null)) return null;
    return { type: "metrics", items };
  }
  if (presentation === "comparison" && lines.length !== 2) return null;
  if (lines.length > 8) return null;
  const items = lines.map((line) => line.kind === "gap" ? null : pair(line.text));
  if (!items.every((item): item is LabelBody => item !== null)) return null;
  return { type: presentation, items };
}

/** Only unwrap formatting around a complete evidence span. Never remove
 * interior markup: a tag or emphasis marker can separate tokens or change
 * their meaning (for example, 1<sup>2</sup> is not 12). */
function unwrapEvidence(text: string): string {
  const trimmed = text.trim();
  const markdown = trimmed.match(/^\*\*([^*]+)\*\*$/);
  const html = trimmed.match(/^<(b|strong|em|i|p)>([^<>]+)<\/\1>$/i);
  return (markdown?.[1] ?? html?.[2] ?? trimmed).trim();
}

function ambiguousMarkup(text: string): boolean {
  return /<[A-Za-z/!?][^>]*>|\*\*|~~|`/.test(text);
}

function sourceMetric(text: string): ReturnType<typeof metricPair> {
  // Also support a bold label that includes its colon, e.g. **Count:** 12.
  const line = unwrapEvidence(text)
    .replace(/^\*\*([^*:：]+)([:：])\*\*/, "$1$2")
    .replace(/^<(b|strong|em|i)>([^<>:：]+)([:：])<\/\1>/i, "$2$3");
  const fields = pair(line);
  if (!fields) return null;
  const label = unwrapEvidence(fields.title);
  const value = unwrapEvidence(fields.body);
  if (ambiguousMarkup(label) || ambiguousMarkup(value)) return null;
  return metricPair(`${label}: ${value}`);
}

/**
 * Generation-time evidence check for the two high-risk visual roles.
 * A metric's exact label/value pair must be an explicit source line; a
 * quote must be a contiguous verbatim excerpt. No source is stored in
 * annotations. This deliberately does not claim to fact-check prose or
 * verify the truth of the user's source.
 */
export function editorialSourceIssues(note: NoteStructure, source: string): string[] {
  // Normalize whitespace without deleting markup or joining physical lines.
  const sourceLines = normalizeLineBreaks(source).split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim());
  const quoteLines = sourceLines.map(unwrapEvidence).filter((line) => !ambiguousMarkup(line));
  const sourceMetrics = parseContentLines(sourceLines.join("\n")).flatMap((line) => {
    if (line.kind !== "text" && line.kind !== "bullet") return [];
    const item = sourceMetric(line.text);
    return item ? [item] : [];
  });
  const errors: string[] = [];
  note.sections.forEach((section, index) => {
    const composition = composeSection(section, section.presentation);
    if (composition?.type === "metrics" && !composition.items.every((item) =>
      sourceMetrics.some((original) => original.label === item.label && original.value === item.value))) {
      errors.push("Section " + (index + 1) + ": metrics must copy exact label/value pairs from explicit source lines. Use ordinary prose if unavailable.");
    }
    if (composition?.type === "quote" && !quoteLines.some((line) => line.includes(composition.text))) {
      errors.push("Section " + (index + 1) + ": quote must be a verbatim source excerpt. Use ordinary prose for paraphrases or translations.");
    }
  });
  return errors;
}

/** Explicit plain-note projection for callers that do not want layout hints. */
export function stripEditorialAnnotations(note: NoteStructure): NoteStructure {
  const { titleAccent: _accent, ...base } = note;
  return { ...base, sections: note.sections.map(({ presentation: _presentation, cardColumns: _columns, ...section }) => section) };
}
