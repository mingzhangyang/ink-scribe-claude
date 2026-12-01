import { isEditorialDocument, type EditorialBlock, type EditorialDocument, type EditorialLeaf, type ColumnsBlock, type HeroBlock } from "./editorial.ts";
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

/** Find a visible block and its immediate siblings. Columns cannot nest. */
export function locateEditorialBlock(document: EditorialDocument, id: string): {
  block: EditorialBlock; siblings: EditorialBlock[]; parent?: ColumnsBlock; column?: 0 | 1;
} | undefined {
  for (const block of document.blocks) {
    if (block.id === id) return { block, siblings: document.blocks };
    if (block.type === "columns") {
      for (const column of [0, 1] as const) {
        const siblings = block.columns[column];
        const child = siblings.find(item => item.id === id);
        if (child) return { block: child, siblings, parent: block, column };
      }
    }
  }
}

/** Every content or order edit must pass the complete existing document guard. */
export function editEditorialSiblings(document: EditorialDocument, id: string, edit: (items: EditorialBlock[]) => EditorialBlock[]): EditorialDocument {
  const at = locateEditorialBlock(document, id);
  if (!at) return document;
  const items = edit(at.siblings);
  if (items === at.siblings) return document;
  const blocks = at.parent ? document.blocks.map(block => {
    if (block !== at.parent || block.type !== "columns") return block;
    const columns: ColumnsBlock["columns"] = [...block.columns];
    columns[at.column!] = items as EditorialLeaf[];
    return { ...block, columns };
  }) : items;
  const next = { ...document, blocks };
  return isEditorialDocument(next) ? next : document;
}

/** The hero stays first; movement is only between immediate siblings. */
export function moveEditorialBlock(document: EditorialDocument, id: string, delta: -1 | 1): EditorialDocument {
  return editEditorialSiblings(document, id, items => {
    const index = items.findIndex(block => block.id === id), target = index + delta;
    if (target < 0 || target >= items.length || items[index].type === "hero" || items[target].type === "hero") return items;
    const next = [...items]; [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
}

function freshEditorialId(document: EditorialDocument): string {
  const ids = document.blocks.flatMap(b => b.type === "columns" ? [b.id, ...b.columns.flat().map(c => c.id)] : [b.id]);
  let i = 1;
  while (ids.some(id => id === "block-" + i || id.startsWith("block-" + i + "-"))) i++;
  return "block-" + i;
}

export const editorialInsertTypes = ["section-header", "paragraph", "card-grid", "metrics", "callout", "quote", "columns"] as const;
export function newEditorialBlock(document: EditorialDocument, type: typeof editorialInsertTypes[number]): EditorialBlock {
  const id = freshEditorialId(document);
  switch (type) {
    case "section-header": return { id, type, title: "" };
    case "paragraph": return { id, type, text: "" };
    case "card-grid": return { id, type, columns: 2, items: [{ title: "", body: "" }, { title: "", body: "" }] };
    case "metrics": return { id, type, items: [{ label: "", value: "" }] };
    case "callout": return { id, type, text: "" };
    case "quote": return { id, type, text: "" };
    case "columns": return { id, type, ratio: "equal", columns: [[{ id: id + "-left", type: "paragraph", text: "" }], [{ id: id + "-right", type: "paragraph", text: "" }]] };
  }
}

export function copyEditorialBlock(document: EditorialDocument, block: EditorialBlock): EditorialBlock {
  const copy = structuredClone(block);
  copy.id = freshEditorialId(document);
  if (copy.type === "columns") copy.columns.forEach((column, i) => column.forEach((child, j) => { child.id = copy.id + "-" + i + "-" + j; }));
  return copy;
}
