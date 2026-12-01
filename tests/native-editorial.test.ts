import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { STYLES } from "../shared/options.ts";
import { LAYOUTS } from "../src/components/note/layouts.tsx";
import { labelsFor } from "../src/components/note/parts.tsx";
import { useNoteStore } from "../src/state/store.ts";
import { isEditorialDocument, type EditorialDocument } from "../shared/editorial.ts";
import { nativeEditorialNote, editorialText, editorialBlockText, moveEditorialBlock, editEditorialSiblings, locateEditorialBlock, editorialInsertTypes, newEditorialBlock, copyEditorialBlock } from "../shared/native-editorial.ts";
import { readDocument, type NoteDocument } from "../shared/document.ts";
import { validateEditorialPublishRequest, validateEditorialPublishedContent, validatePublishRequest } from "../shared/publishing.ts";
import { DEFAULT_SETTINGS } from "../shared/settings.ts";
import { EDITORIAL_THEMES } from "../shared/editorial-theme.ts";
import { readDraft, writeDraft } from "../src/drafts/storage.ts";
import { backupOf, getEntry, importBackup, listEntries, saveEntry, searchTextOf } from "../src/library/storage.ts";
import { notePage } from "../worker/pages.ts";
import { fetchPublishedNote } from "../src/api.ts";

const poster: EditorialDocument = {
  kind: "editorial", schemaVersion: 1, language: "en",
  blocks: [
    { id: "hero", type: "hero", title: [{ text: "Knowledge " }, { text: "poster", tone: "accent" }], eyebrow: "EDITION", subtitle: "Independent block tree" },
    ...Array.from({ length: 7 }, (_, i) => ({ id: "paragraph-" + i, type: "paragraph" as const, text: "Paragraph " + i })),
    { id: "columns", type: "columns", ratio: "2:1", columns: [
      [{ id: "metric", type: "metrics", items: [{ value: "12", label: "Count", detail: "Nested detail" }] }],
      [{ id: "quote", type: "quote", text: "Source excerpt", attribution: "Author" }, { id: "rule", type: "divider" }],
    ] },
  ],
};
const settings = { ...DEFAULT_SETTINGS, layout: "editorial" as const, doodleMode: "none" as const };
const request = { schemaVersion: 2, document: poster };
const local: NoteDocument = {
  note: nativeEditorialNote(poster), input: { text: "Local source only", template: "general", language: "en", detail: "standard" },
  settings, stickers: [], aiDoodle: null, source: "local",
};

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("window", { addEventListener: vi.fn() });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

describe("E5 native editorial persistence and contract", () => {
  it("round-trips more than six blocks and nested native fields without a duplicate body", async () => {
    expect(local.note?.sections).toEqual([]);
    expect(local.note?.title).toBe("Knowledge poster");
    expect(readDocument(JSON.parse(JSON.stringify(local)))).toEqual(local);
    await writeDraft(null, local, true);
    expect((await readDraft())?.document).toEqual(local);
    const saved = await saveEntry(null, local);
    expect((await getEntry(saved.id))?.document).toEqual(local);
    expect(searchTextOf(local)).toContain("nested detail");
    expect(searchTextOf(local)).toContain("author");
    const backup = backupOf([saved]);
    expect(await importBackup(backup)).toEqual({ added: 0, skipped: 1 });
    vi.stubGlobal("indexedDB", new IDBFactory());
    expect(await importBackup(backup)).toEqual({ added: 1, skipped: 0 });
    expect((await listEntries()).entries[0].document).toEqual(local);
  });
  it.each(EDITORIAL_THEMES)("preserves %s across native drafts, library backup and publishing", async (theme) => {
    const themed = { ...local, settings: { ...settings, editorialTheme: theme } };
    expect(readDocument(JSON.parse(JSON.stringify(themed)))).toEqual(themed);
    await writeDraft(null, themed, true);
    expect((await readDraft())?.document).toEqual(themed);
    const saved = await saveEntry(null, themed);
    const backup = backupOf([saved]);
    vi.stubGlobal("indexedDB", new IDBFactory());
    expect(await importBackup(backup)).toEqual({ added: 1, skipped: 0 });
    expect((await listEntries()).entries[0].document).toEqual(themed);
    const publication = { ...request, appearance: { layout: "editorial", editorialTheme: theme } };
    expect(validateEditorialPublishRequest(publication)).toEqual({ ok: true, value: publication });
    const snapshot = { document: poster, settings: themed.settings, stickers: [] };
    expect(validateEditorialPublishedContent(snapshot)).toEqual({ ok: true, value: snapshot });
  });
  it("round-trips shared appearance preferences in native drafts, backup and v2 publication", async () => {
    const themed: NoteDocument = { ...local, settings: { ...settings, canvasTheme: "technology", typography: "mixed", customPaperInk: true } };
    expect(readDocument(JSON.parse(JSON.stringify(themed)))).toEqual(themed);
    await writeDraft(null, themed, true);
    expect((await readDraft())?.document).toEqual(themed);
    const saved = await saveEntry(null, themed);
    const backup = backupOf([saved]);
    vi.stubGlobal("indexedDB", new IDBFactory());
    expect(await importBackup(backup)).toEqual({ added: 1, skipped: 0 });
    expect((await listEntries()).entries[0].document).toEqual(themed);
    const publication = { ...request, appearance: { layout: "editorial", canvasTheme: "technology", typography: "mixed", customPaperInk: true } };
    expect(validateEditorialPublishRequest(publication)).toEqual({ ok: true, value: publication });
    const snapshot = { document: poster, settings: themed.settings, stickers: [] };
    expect(validateEditorialPublishedContent(snapshot)).toEqual({ ok: true, value: snapshot });
  });
  it("reconstructs metadata and rejects corrupt native drafts instead of flattening them", () => {
    expect(readDocument({ ...local, note: { ...local.note, title: "stale" } }).note?.title).toBe("Knowledge poster");
    expect(readDocument({ ...local, settings: DEFAULT_SETTINGS }).settings.layout).toBe(DEFAULT_SETTINGS.layout);
    expect(readDocument({ ...local, settings: { ...settings, layout: undefined } }).settings.layout).toBe("editorial");
    expect(() => readDocument({ ...local, note: { ...local.note, editorialDocument: { ...poster, blocks: [] } } })).toThrow("Invalid native editorial draft");
    const reordered = moveEditorialBlock(poster, "paragraph-1", -1);
    expect(reordered.blocks[1].id).toBe("paragraph-1");
    expect(moveEditorialBlock(poster, "paragraph-0", -1)).toBe(poster);
    expect(editorialText(reordered)).toContain("Nested detail");
  });
  it("validates closed v2 content and preserves v1 rejection of native fields", () => {
    expect(validateEditorialPublishRequest(request)).toEqual({ ok: true, value: request });
    expect(validateEditorialPublishedContent({ document: poster, settings, stickers: [] }).ok).toBe(true);
    expect(validatePublishRequest(request).ok).toBe(false);
    for (const invalid of [
      { ...request, text: "private source" },
      { ...request, note: local.note },
      { ...request, appearance: { layout: "unknown" } },
      { ...request, document: { ...poster, blocks: [...poster.blocks, poster.blocks[1]] } },
      { ...request, document: { ...poster, blocks: poster.blocks.slice(1) } },
      { ...request, document: { ...poster, blocks: [...poster.blocks, { id: "html", type: "html", html: "<script>" }] } },
    ]) expect(validateEditorialPublishRequest(invalid).ok).toBe(false);
  });
  it("provides the full native document to the viewer and escaped SSR text for indexing", async () => {
    const malicious: EditorialDocument = { ...poster, blocks: [...poster.blocks, { id: "literal", type: "paragraph", text: "<script>alert(1)</script>" }] };
    const published = {
      id: "A".repeat(22), url: "https://ink.example/n/" + "A".repeat(22), title: "Knowledge poster", summary: "Summary",
      language: "en" as const, layout: "editorial", template: "general", visibility: "unlisted" as const,
      createdAt: "2026-11-30T00:00:00Z", updatedAt: "2026-11-30T00:00:00Z",
      schemaVersion: 2 as const, document: malicious, settings, stickers: [],
    };
    const meta = notePage("https://ink.example", published);
    expect(meta.body).toContain("Nested detail");
    expect(meta.body).toContain("Author");
    expect(meta.body).toContain("&lt;script&gt;");
    expect(meta.body).not.toContain("<script>alert(1)</script>");
    expect(meta.robots).toBe("noindex, nofollow");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(published)));
    try {
      const viewed = await fetchPublishedNote(published.id);
      expect(viewed.note.editorialDocument).toEqual(malicious);
      expect(viewed.note.sections).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("E6-B lightweight native editing", () => {
  it("creates valid common modules and avoids all existing IDs", () => {
    for (const type of editorialInsertTypes) {
      const added = newEditorialBlock(poster, type);
      expect(isEditorialDocument({ ...poster, blocks: [...poster.blocks, added] })).toBe(true);
    }
    const doc: EditorialDocument = { ...poster, blocks: [...poster.blocks, { id: "block-1-left", type: "paragraph", text: "" }] };
    expect(newEditorialBlock(doc, "paragraph").id).toBe("block-2");
  });
  it("edits a nested leaf without flattening columns or changing unrelated content", () => {
    const next = editEditorialSiblings(poster, "metric", items => items.map(item => item.type === "metrics" ? { ...item, items: [{ ...item.items[0], value: "14" }] } : item));
    expect(locateEditorialBlock(next, "metric")?.block).toEqual({ id: "metric", type: "metrics", items: [{ value: "14", label: "Count", detail: "Nested detail" }] });
    expect(next.blocks[0]).toBe(poster.blocks[0]);
    expect(locateEditorialBlock(next, "quote")?.block).toBe(locateEditorialBlock(poster, "quote")?.block);
    expect(moveEditorialBlock(next, "quote", 1)).not.toBe(next);
    expect(editEditorialSiblings(next, "metric", () => [])).toBe(next);
    expect(editEditorialSiblings(next, "hero", items => items.slice(1))).toBe(next);
    expect(editEditorialSiblings(next, "missing", () => [])).toBe(next);
  });
  it("duplicates a column with fresh child IDs and preserves diagrams and metadata", () => {
    const diagram = { id: "diagram", type: "diagram" as const, diagram: { afterSection: 0, template: "right-triangle" as const, params: { legRatio: 1 } } };
    const original: EditorialDocument = { ...poster, blocks: [...poster.blocks, diagram] };
    const copy = copyEditorialBlock(original, locateEditorialBlock(original, "columns")!.block);
    const next = editEditorialSiblings(original, "columns", items => [...items, copy]);
    expect(isEditorialDocument(next)).toBe(true);
    expect(next.blocks.length).toBe(original.blocks.length + 1);
    expect(locateEditorialBlock(next, "diagram")?.block).toBe(diagram);
    expect(editorialBlockText(copy)).toEqual(editorialBlockText(locateEditorialBlock(original, "columns")!.block));
    expect(editEditorialSiblings(next, "diagram", items => [...items, diagram])).toBe(next);
  });
});


describe("U4 native layouts are appearance only", () => {
  const rich: EditorialDocument = {
    ...poster,
    blocks: [
      { id: "hero", type: "hero", title: [{ text: "Native " }, { text: "knowledge", tone: "accent" }],
        eyebrow: "EDITION", subtitle: "Complete document", date: "2026-12-01" },
      { id: "heading", type: "section-header", title: "Authored heading", number: "01", eyebrow: "TOPIC" },
      ...poster.blocks.slice(1),
      { id: "cards", type: "card-grid", columns: 2, title: "Cards", items: [{ title: "Card title", body: "Card body", eyebrow: "Card eyebrow" }] },
      { id: "callout", type: "callout", tone: "contrast", title: "Authored conclusion", text: "Keep every authored word." },
      { id: "diagram", type: "diagram", diagram: { afterSection: 0, template: "number-line", params: { start: 0, end: 2, step: 1 }, caption: "Native diagram" } },
    ],
  };
  it.each(STYLES)("renders the original block tree in %s without fake cues, duplicate bodies, or loss", layout => {
    expect(isEditorialDocument(rich)).toBe(true);
    const note = nativeEditorialNote(rich);
    const before = JSON.stringify(note);
    const render = () => renderToStaticMarkup(createElement(LAYOUTS[layout], {
      note, labels: labelsFor(note), seed: 12, naturalness: 0, doodle: null,
    }));
    const html = render();
    expect(html).toBe(render());
    expect(JSON.stringify(note)).toBe(before);
    const ids = [...rich.blocks.flatMap(block => block.type === "columns" ? [block.id, ...block.columns.flat().map(child => child.id)] : [block.id])];
    expect([...html.matchAll(/data-editorial-id="([^"]+)"/g)].map(m => m[1])).toEqual(ids);
    expect([...html.matchAll(/data-content-id="native:([^"]+)"/g)].map(m => m[1])).toEqual(ids);
    for (const value of ["Native ", "knowledge", "EDITION", "Complete document", "2026-12-01",
      "Authored heading", "TOPIC", "Paragraph 6", "Nested detail", "Source excerpt", "Author",
      "Card title", "Card body", "Card eyebrow", "Authored conclusion", "Keep every authored word.", "Native diagram"])
      expect(html).toContain(value);
    expect(html.includes("native-cornell-heading")).toBe(layout.endsWith("cornell"));
    expect(html.includes("native-journal-grid")).toBe(layout === "free-journal");
    expect(note.sections).toEqual([]);
    expect(note.cues).toEqual([]);
  });
  it("keeps native history and nested editing across visual layout changes", () => {
    const initial = nativeEditorialNote(rich);
    const store = useNoteStore.getState();
    store.loadShared({ note: initial, settings, stickers: [], doodle: null });
    const changed = editEditorialSiblings(rich, "quote", items =>
      items.map(block => block.type === "quote" && block.id === "quote" ? { ...block, text: "Edited excerpt" } : block));
    expect(changed).not.toBe(rich);
    store.updateNote(note => nativeEditorialNote(changed, note));
    store.setSettings({ layout: "classic-cornell" });
    expect(useNoteStore.getState().diagramUndo).toHaveLength(1);
    store.undoDiagram();
    expect(useNoteStore.getState().note).toBe(initial);
    expect(useNoteStore.getState().settings.layout).toBe("classic-cornell");
    store.setSettings({ layout: "free-journal" });
    store.redoDiagram();
    expect(useNoteStore.getState().note?.editorialDocument).toEqual(changed);
    expect(useNoteStore.getState().settings.layout).toBe("free-journal");
    expect(locateEditorialBlock(changed, "quote")?.block).toMatchObject({ text: "Edited excerpt" });
  });
  it("does not fabricate a cue lane when the native document has no authored heading", () => {
    const note = nativeEditorialNote(poster);
    const html = renderToStaticMarkup(createElement(LAYOUTS["classic-cornell"], {
      note, labels: labelsFor(note), seed: 12, naturalness: 0, doodle: null,
    }));
    expect(html).toContain('data-has-heading="false"');
    expect(html).not.toContain("native-cornell-heading");
    expect(html).toContain("Paragraph 6");
  });
  it.each(STYLES)("preserves %s through drafts, backup, store and v2 publication", async layout => {
    const appearance = { ...settings, layout, pageSize: "long" as const };
    const doc: NoteDocument = { ...local, settings: appearance, note: nativeEditorialNote(rich) };
    expect(readDocument(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    await writeDraft(null, doc, true);
    expect((await readDraft())?.document).toEqual(doc);
    const saved = await saveEntry(null, doc);
    const backup = backupOf([saved]);
    vi.stubGlobal("indexedDB", new IDBFactory());
    expect(await importBackup(backup)).toEqual({ added: 1, skipped: 0 });
    expect((await listEntries()).entries[0].document).toEqual(doc);
    const publication = { schemaVersion: 2, document: rich, appearance };
    expect(validateEditorialPublishRequest(publication)).toEqual({ ok: true, value: publication });
    const snapshot = { document: rich, settings: appearance, stickers: [] };
    expect(validateEditorialPublishedContent(snapshot)).toEqual({ ok: true, value: snapshot });
    const store = useNoteStore.getState();
    store.loadDocument(doc, null);
    expect(useNoteStore.getState().settings.layout).toBe(layout);
    expect(useNoteStore.getState().note?.editorialDocument).toEqual(rich);
    store.loadShared({ note: doc.note!, settings: appearance, stickers: [], doodle: null });
    expect(useNoteStore.getState().settings.layout).toBe(layout);
    const current = useNoteStore.getState().note;
    store.setSettings({ layout: "editorial" });
    store.setSettings({ layout });
    expect(useNoteStore.getState().settings.layout).toBe(layout);
    expect(useNoteStore.getState().note).toBe(current);
    expect(useNoteStore.getState().diagramUndo).toEqual([]);
  });
});
