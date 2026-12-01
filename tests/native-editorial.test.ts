import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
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
    expect(readDocument({ ...local, settings: DEFAULT_SETTINGS }).settings.layout).toBe("editorial");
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
      { ...request, appearance: { layout: "minimal" } },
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
