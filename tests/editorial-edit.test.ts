import { describe, expect, it } from "vitest";
import { applyModuleContent, applyModuleFields, insertEditorialSection, moduleFieldsFor, setModuleCardColumns } from "../shared/editorial-edit.ts";
import { editorialFromNote, isEditorialDocument } from "../shared/editorial.ts";
import { readDocument, type NoteDocument } from "../shared/document.ts";
import { NOTE_LIMITS, normalizeNoteStructure, type NoteSection, type NoteStructure } from "../shared/note.ts";
import { validatePublishRequest } from "../shared/publishing.ts";
import { DEFAULT_SETTINGS } from "../shared/settings.ts";
import { reorderSection, removeSection } from "../src/diagrams/editor.ts";

const cards: NoteSection = { heading: "Cards", content: "Alpha：One\nBeta：Two\nGamma：Three", highlights: [], presentation: "card-grid" };
const note: NoteStructure = {
  title: "Editorial poster", cues: [], summary: "",
  sections: [cards, { content: "Original paragraph.", highlights: [] }],
  diagrams: [{ afterSection: 0, template: "right-triangle", params: { legRatio: 1 } }],
};

describe("E4 editorial authoring commands", () => {
  it("preserves unchanged punctuation and the original body during compatible type changes", () => {
    const fields = moduleFieldsFor(cards, "card-grid");
    expect(applyModuleFields(cards, "card-grid", fields)).toBe(cards);
    expect(applyModuleContent(cards, "paragraph", cards.content)).toEqual({ heading: cards.heading, content: cards.content, highlights: [] });
    expect(applyModuleContent(cards, "comparison", cards.content)).toBeNull();
    expect(moduleFieldsFor(cards, "comparison")).toEqual({ kind: "raw", text: cards.content });
  });
  it("edits columns and their ratios without losing text", () => {
    const section: NoteSection = { content: "Left.\n\nRight.", highlights: [], presentation: "columns" };
    const fields = moduleFieldsFor(section, "columns-2-1");
    const changed = applyModuleFields(section, "columns-2-1", fields);
    expect(changed).toMatchObject({ content: section.content, presentation: "columns-2-1" });
    expect(applyModuleFields(section, "columns-1-2", { kind: "columns", parts: ["Left edited.", "Right."] }))
      .toMatchObject({ content: "Left edited.\n\nRight.", presentation: "columns-1-2" });
    expect(applyModuleFields(section, "columns", { kind: "columns", parts: ["", "Right."] })).toBeNull();
  });
  it("supports manual metric and numbered item editing, without inventing source evidence", () => {
    const metrics: NoteSection = { content: "Count: 12\nRate: 90%", highlights: [], presentation: "metrics" };
    expect(applyModuleFields(metrics, "metrics", { kind: "items", items: [{ title: "Count", body: "13" }, { title: "Rate", body: "90%" }] }))
      .toMatchObject({ content: "Count: 13\nRate: 90%", presentation: "metrics" });
    expect(applyModuleFields(metrics, "metrics", { kind: "items", items: [{ title: "Count", body: "unknown" }, { title: "Rate", body: "90%" }] })).toBeNull();
    expect(applyModuleFields(cards, "steps", { kind: "items", items: [{ title: "Beta", body: "Two" }, { title: "Alpha", body: "One" }] }))
      .toMatchObject({ content: "1. Beta: Two\n2. Alpha: One", presentation: "steps" });
  });
  it("rejects malformed fields, overlong content, and implicit highlight deletion", () => {
    expect(applyModuleFields(cards, "card-grid", { kind: "items", items: [{ title: "A:B", body: "One" }, { title: "C", body: "Two" }] })).toBeNull();
    expect(applyModuleFields(cards, "card-grid", { kind: "items", items: [{ title: "A", body: "One\nTwo" }, { title: "B", body: "Three" }] })).toBeNull();
    expect(applyModuleContent(cards, "paragraph", "x".repeat(NOTE_LIMITS.content + 1))).toBeNull();
    const highlighted: NoteSection = { ...cards, highlights: ["One"] };
    expect(applyModuleContent(highlighted, "card-grid", highlighted.content)).toBeNull();
    expect(applyModuleContent(highlighted, "paragraph", highlighted.content)?.highlights).toEqual(["One"]);
  });
  it("preserves diagram ownership on insertion, reorder and deletion", () => {
    const inserted = insertEditorialSection(note, 0);
    expect(inserted.sections[0]).toEqual({ content: "", highlights: [] });
    expect(inserted.sections[1]).toBe(cards);
    expect(inserted.diagrams?.[0].afterSection).toBe(1);
    const reordered = reorderSection(inserted, 1, 1);
    expect(reordered.sections[2]).toBe(cards);
    expect(reordered.diagrams?.[0].afterSection).toBe(2);
    const removed = removeSection(reordered, 0);
    expect(removed.diagrams?.[0].afterSection).toBe(1);
    expect(removed.sections[1]).toBe(cards);
    expect(insertEditorialSection(note, -1)).toBe(note);
    const full = { ...note, sections: Array.from({ length: NOTE_LIMITS.maxSections }, () => cards) };
    expect(insertEditorialSection(full, 0)).toBe(full);
    expect(note.diagrams?.[0].afterSection).toBe(0);
  });
  it("renders and round-trips explicit card column preferences; rejects unrelated fields", () => {
    const selected = setModuleCardColumns(cards, 2);
    const withColumns = { ...note, sections: [selected, note.sections[1]] };
    const doc = editorialFromNote(withColumns);
    expect(isEditorialDocument(doc)).toBe(true);
    expect(doc.blocks.find((block) => block.type === "card-grid")).toMatchObject({ columns: 2 });
    expect(setModuleCardColumns(selected, undefined)).toEqual(cards);
    expect(applyModuleContent(selected, "paragraph", selected.content)?.cardColumns).toBeUndefined();
    const draft: NoteDocument = { note: withColumns, input: { text: "", template: "general", language: "auto", detail: "standard" }, settings: { ...DEFAULT_SETTINGS, layout: "editorial" }, stickers: [], aiDoodle: null, source: "local" };
    expect(readDocument(JSON.parse(JSON.stringify(draft))).note).toEqual(withColumns);
    expect(validatePublishRequest({ schemaVersion: 1, note: withColumns }).ok).toBe(true);
    const normalized = normalizeNoteStructure(withColumns);
    expect(normalized.ok && normalized.value.sections[0].cardColumns).toBe(2);
    expect(validatePublishRequest({ schemaVersion: 1, note: { ...note, sections: [{ ...cards, cardColumns: 5 }] } }).ok).toBe(false);
    expect(validatePublishRequest({ schemaVersion: 1, note: { ...note, sections: [{ ...cards, presentation: "paragraph", cardColumns: 2 }] } }).ok).toBe(false);
  });
});
