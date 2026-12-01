import { composeSection, isSectionPresentation, isCardColumns, type CardColumns, type LabelBody, type SectionPresentation } from "./editorial-composition.ts";
import { NOTE_LIMITS, type NoteSection, type NoteStructure } from "./note.ts";
import { charLength } from "./text.ts";

/** Temporary editor fields, never stored as a second copy of note content. */
export type ModuleFields =
  | { kind: "text" | "raw"; text: string }
  | { kind: "columns"; parts: [string, string] }
  | { kind: "items"; items: LabelBody[] };

const isColumns = (role: SectionPresentation) =>
  role === "columns" || role === "columns-1-2" || role === "columns-2-1" || role === "intro";

export function moduleItemLimit(role: SectionPresentation): number {
  return role === "comparison" ? 2 : role === "metrics" ? 4 : 8;
}

/** Incompatible existing content is shown verbatim for explicit conversion.
 * Only an empty block gets empty structured fields: never fabricate data. */
export function moduleFieldsFor(section: NoteSection, role: SectionPresentation): ModuleFields {
  const content = section.content;
  if (role === "paragraph" || role === "callout" || role === "quote") return { kind: "text", text: content };
  if (!content.trim()) {
    return isColumns(role) ? { kind: "columns", parts: ["", ""] }
      : { kind: "items", items: [{ title: "", body: "" }, { title: "", body: "" }] };
  }
  const composition = composeSection({ content, highlights: [] }, role);
  if (!composition) return { kind: "raw", text: content };
  switch (composition.type) {
    case "columns":
    case "intro": return { kind: "columns", parts: [...composition.parts] };
    case "card-grid":
    case "comparison":
    case "steps": return { kind: "items", items: composition.items.map((item) => ({ ...item })) };
    case "metrics": return { kind: "items", items: composition.items.map(({ label, value }) => ({ title: label, body: value })) };
    default: return { kind: "raw", text: content };
  }
}

export function serializeModuleFields(role: SectionPresentation, fields: ModuleFields): string | null {
  switch (fields.kind) {
    case "text":
    case "raw": return fields.text;
    case "columns":
      return isColumns(role) ? fields.parts.join("\n\n") : null;
    case "items": {
      if (role !== "card-grid" && role !== "steps" && role !== "metrics" && role !== "comparison") return null;
      if (fields.items.length < 2 || fields.items.length > moduleItemLimit(role)
        || (role === "comparison" && fields.items.length !== 2)) return null;
      // A colon/newline in a label or a newline in a value would change the
      // field boundaries. Reject instead of interpreting or discarding text.
      if (fields.items.some(({ title, body }) => !title.trim() || !body.trim()
        || title !== title.trim() || body !== body.trim()
        || /[:：\r\n]/.test(title) || /[\r\n]/.test(body))) return null;
      const content = fields.items.map(({ title, body }, i) =>
        (role === "steps" ? String(i + 1) + ". " : "") + title + ": " + body).join("\n");
      // The shared parser strips list markers. Require the exact fields to
      // survive serialization, rather than silently changing user labels.
      const parsed = moduleFieldsFor({ content, highlights: [] }, role);
      if (parsed.kind !== "items" || parsed.items.length !== fields.items.length
        || parsed.items.some(({ title, body }, i) => title !== fields.items[i].title
          || body !== fields.items[i].body)) return null;
      return content;
    }
  }
}

/** A user chooses a role explicitly; unlike generation, user-authored metric
 * values and quotations are not verified against the source. Keep highlights
 * intact and require compatible structure before committing. */
export function applyModuleContent(section: NoteSection, role: unknown, content: string): NoteSection | null {
  if (!isSectionPresentation(role) || charLength(content) > NOTE_LIMITS.content) return null;
  const next: NoteSection = { ...section, content };
  if (role === "paragraph") delete next.presentation;
  else next.presentation = role;
  if (role !== "card-grid") delete next.cardColumns;
  if (!composeSection(next, role)) return null;
  if (next.cardColumns !== undefined && !isCardColumns(next.cardColumns)) delete next.cardColumns;
  return JSON.stringify(next) === JSON.stringify(section) ? section : next;
}

export function applyModuleFields(section: NoteSection, role: SectionPresentation, fields: ModuleFields): NoteSection | null {
  // If no fields changed, keep the original punctuation, spacing and markers.
  const content = JSON.stringify(fields) === JSON.stringify(moduleFieldsFor(section, role))
    ? section.content : serializeModuleFields(role, fields);
  return content === null ? null : applyModuleContent(section, role, content);
}

export function setModuleCardColumns(section: NoteSection, columns: CardColumns | undefined): NoteSection {
  if (section.presentation !== "card-grid" || !composeSection(section, "card-grid")
    || (columns !== undefined && !isCardColumns(columns))) return section;
  if (section.cardColumns === columns) return section;
  const next = { ...section };
  if (columns === undefined) delete next.cardColumns;
  else next.cardColumns = columns;
  return next;
}

/** Insertion keeps diagrams attached to their original sections. */
export function insertEditorialSection(note: NoteStructure, index: number): NoteStructure {
  if (!Number.isSafeInteger(index) || index < 0 || index > note.sections.length
    || note.sections.length >= NOTE_LIMITS.maxSections) return note;
  const sections = [...note.sections];
  sections.splice(index, 0, { content: "", highlights: [] });
  const diagrams = note.diagrams?.map((diagram) => diagram.afterSection >= index
    ? { ...diagram, afterSection: diagram.afterSection + 1 } : diagram);
  return { ...note, sections, ...(diagrams ? { diagrams } : {}) };
}
