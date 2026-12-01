import { isEditorialDocument, type EditorialBlock, type EditorialDocument, type HeroBlock } from "./editorial.ts";
import type { NoteStructure } from "./note.ts";

/** Derived metadata, never an alternative editable copy of the block tree. */
export function editorialTitle(document: EditorialDocument): string {
  const hero = document.blocks[0] as HeroBlock;
  return hero.title.map((run) => run.text).join("");
}

/** Visible authored text in reading order; used for search, SEO and summaries.
 * No traversal of IDs, coordinates or non-display metadata. */
export function editorialBlockText(block: EditorialBlock): string[] {
  const nonempty = (...values: (string | undefined)[]) => values.filter((value): value is string => !!value);
  switch (block.type) {
    case "hero": return nonempty(block.eyebrow, block.title.map((run) => run.text).join(""), block.subtitle, block.date);
    case "section-header": return nonempty(block.number, block.eyebrow, block.title);
    case "paragraph": return [block.text];
    case "columns": return block.columns.flatMap((column) => column.flatMap(editorialBlockText));
    case "card-grid": return [...nonempty(block.title), ...block.items.flatMap((item) => nonempty(item.eyebrow, item.title, item.body))];
    case "steps":
    case "comparison": return block.items.flatMap((item) => nonempty(item.eyebrow, item.title, item.body));
    case "metrics": return block.items.flatMap((item) => nonempty(item.label, item.value, item.detail));
    case "callout": return nonempty(block.title, block.text);
    case "quote": return nonempty(block.text, block.attribution);
    case "diagram": return [...nonempty(block.diagram.caption), ...(block.diagram.primitives ?? []).flatMap((primitive) =>
      primitive.type === "label" ? [primitive.text] :
        primitive.type === "line" || primitive.type === "arrow" || primitive.type === "arc" ? nonempty(primitive.label) : [])];
    case "divider": return [];
  }
}
export function editorialText(document: EditorialDocument): string {
  return document.blocks.flatMap(editorialBlockText).join("\n");
}

/** A valid native document is the sole authority for content. The note shell
 * lets existing fit/export/draft code track identity and file names, without
 * storing a duplicate body or projecting native content into six sections. */
export function nativeEditorialNote(document: EditorialDocument, decoration?: Pick<NoteStructure, "doodleSpec" | "doodleTheme" | "doodlePrompt">): NoteStructure {
  if (!isEditorialDocument(document)) throw new Error("Invalid native editorial document");
  const hero = document.blocks[0] as HeroBlock;
  const firstBody = document.blocks.slice(1).flatMap(editorialBlockText).find((text) => text.trim()) ?? hero.subtitle ?? "";
  const summary = Array.from(firstBody.replace(/\s+/g, " ").trim()).slice(0, 140).join("");
  return {
    title: editorialTitle(document), ...(hero.date !== undefined ? { date: hero.date } : {}),
    cues: [], sections: [], summary, editorialDocument: document,
    ...(decoration?.doodleSpec ? { doodleSpec: decoration.doodleSpec } : {}),
    ...(decoration?.doodleTheme ? { doodleTheme: decoration.doodleTheme } : {}),
    ...(decoration?.doodlePrompt ? { doodlePrompt: decoration.doodlePrompt } : {}),
  };
}

/** Reorder root blocks without changing stable IDs. The hero stays first. */
export function moveEditorialBlock(document: EditorialDocument, id: string, delta: -1 | 1): EditorialDocument {
  const index = document.blocks.findIndex((block) => block.id === id);
  const target = index + delta;
  if (index <= 0 || target <= 0 || target >= document.blocks.length) return document;
  const blocks = [...document.blocks];
  [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
  return { ...document, blocks };
}
