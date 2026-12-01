import { describe, expect, it } from "vitest";
import { allowsPresentation, composeSection, editorialSourceIssues, LAYOUT_PRESENTATIONS, restrictGeneratedPresentation, stripEditorialAnnotations, validTitleAccent } from "../shared/editorial-composition.ts";
import { editorialFromNote, isEditorialDocument } from "../shared/editorial.ts";
import { normalizeNoteStructure, type NoteStructure } from "../shared/note.ts";
import { readDocument, type NoteDocument } from "../shared/document.ts";
import { DEFAULT_SETTINGS } from "../shared/settings.ts";
import { validatePublishRequest, validatePublishedContent } from "../shared/publishing.ts";

const note: NoteStructure = {
  title: "From source to poster", titleAccent: "poster",
  cues: [], summary: "Keep the source visible.",
  sections: [
    { heading: "Opening", content: "Read carefully.\n\nKeep the full argument.", highlights: [], presentation: "intro" },
    { heading: "Method", content: "1. Read: Read the text.\n2. Organize: Group the ideas.\n3. Review: Check the result.\n4. Export: Save the image.", highlights: [], presentation: "steps" },
    { heading: "Measured values", content: "Participants: 12\nCompletion: 90%\nDuration: 4 days", highlights: [], presentation: "metrics" },
    { heading: "Contrast", content: "Draft: Editable words.\nImage: Fixed presentation.", highlights: [], presentation: "comparison" },
    { heading: "Quote", content: "Keep the source visible.", highlights: [], presentation: "quote" },
    { heading: "Details", content: "One paragraph.\n\nAnother paragraph.", highlights: [], presentation: "columns-2-1" },
  ],
};
const source = note.sections.map((section) => section.content).join("\n\n");
const document: NoteDocument = {
  input: { text: source, template: "general", language: "en", detail: "detailed" },
  note, settings: { ...DEFAULT_SETTINGS, layout: "editorial" },
  stickers: [], aiDoodle: null, source: "ai",
};

describe("E3 source-preserving composition", () => {
  it("projects a mixed editorial poster deterministically with all original values and text", () => {
    const before = JSON.stringify(note);
    const projected = editorialFromNote(note);
    expect(isEditorialDocument(projected)).toBe(true);
    expect(projected).toEqual(editorialFromNote(note));
    expect(projected.blocks[0]).toMatchObject({ type: "hero", title: [{ text: "From source to " }, { text: "poster", tone: "accent" }] });
    expect(projected.blocks.filter((block) => block.type !== "section-header").map((block) => block.type))
      .toEqual(["hero", "columns", "steps", "metrics", "comparison", "quote", "columns", "callout"]);
    expect(projected.blocks.find((block) => block.type === "steps")).toMatchObject({ items: [
      { title: "Read", body: "Read the text." },
      { title: "Organize", body: "Group the ideas." },
      { title: "Review", body: "Check the result." },
      { title: "Export", body: "Save the image." },
    ] });
    expect(projected.blocks.find((block) => block.type === "metrics")).toMatchObject({ items: [
      { label: "Participants", value: "12" }, { label: "Completion", value: "90%" }, { label: "Duration", value: "4 days" },
    ] });
    expect(projected.blocks.find((block) => block.type === "columns")).toMatchObject({ ratio: "1:2", columns: [
      [{ type: "callout", text: "Read carefully." }], [{ type: "paragraph", text: "Keep the full argument." }],
    ] });
    expect(JSON.stringify(note)).toBe(before);
  });
  it("checks source pairs, not just numerical tokens, and exact quotations", () => {
    expect(editorialSourceIssues(note, source)).toEqual([]);
    expect(editorialSourceIssues(note, source.replace("Participants: 12", "Other participants: 12"))).toHaveLength(1);
    expect(editorialSourceIssues(note, source.replace("Completion: 90%", "Completion: 91%"))).toHaveLength(1);
    expect(editorialSourceIssues(note, source.replace("Keep the source visible.", "Make the source visible."))).toHaveLength(1);
  });
  it("does not guess a layout when an annotation has incompatible or incomplete content", () => {
    const cases = [
      { presentation: "steps", content: "1. A: Alpha\n3. B: Beta" },
      { presentation: "steps", content: "- A: Alpha\n- B: Beta" },
      { presentation: "metrics", content: "A: Many\nB: Few" },
      { presentation: "comparison", content: "A: Alpha\nB: Beta\nC: Gamma" },
      { presentation: "card-grid", content: "A: Alpha\nMore context" },
      { presentation: "columns", content: "First.\n\nSecond.\n\nThird." },
      { presentation: "quote", content: "1. Not a quotation" },
      { presentation: "html", content: "ordinary prose" },
    ];
    for (const section of cases) {
      expect(composeSection({ content: section.content, highlights: [] }, section.presentation)).toBeNull();
    }
    expect(composeSection({ content: "A: Alpha\nB: Beta", highlights: ["Alpha"] }, "comparison")).toBeNull();
    const broken: NoteStructure = { ...note, sections: [{ content: "Keep all of this text.", highlights: ["all"], presentation: "metrics" }] };
    expect(editorialFromNote(broken).blocks.find((block) => block.type === "paragraph")).toMatchObject({ text: broken.sections[0].content, highlights: ["all"] });
    expect(validTitleAccent("word word", "word")).toBe(false);
    expect(validTitleAccent("word", "word")).toBe(false);
  });
  it("supports ordinary text and explicit card and callout annotations", () => {
    expect(composeSection({ content: "A: Alpha\nB: Beta", highlights: [] }, "card-grid")).toMatchObject({ type: "card-grid", items: [{ title: "A", body: "Alpha" }, { title: "B", body: "Beta" }] });
    expect(composeSection({ content: "Keep this.", highlights: [] }, "callout")).toEqual({ type: "callout", text: "Keep this." });
    expect(composeSection({ content: "Any text", highlights: ["Any"] }, "paragraph")).toEqual({ type: "paragraph" });
  });
  it("round-trips generated annotations through normalization, drafts and v1 publication", () => {
    const normalized = normalizeNoteStructure(note);
    expect(normalized.ok && normalized.value.titleAccent).toBe("poster");
    expect(normalized.ok && normalized.value.sections).toEqual(note.sections);
    expect(readDocument(JSON.parse(JSON.stringify(document))).note).toEqual(note);
    expect(validatePublishRequest({ schemaVersion: 1, note, appearance: { layout: "editorial" } }).ok).toBe(true);
    const published = validatePublishedContent({ note, settings: document.settings, stickers: [] });
    expect(published.ok && published.value.note).toEqual(note);
    const notebook = stripEditorialAnnotations(note);
    expect(notebook.titleAccent).toBeUndefined();
    expect(notebook.sections.every((section) => section.presentation === undefined)).toBe(true);
    expect(notebook.sections.map((section) => section.content)).toEqual(note.sections.map((section) => section.content));
  });
  it("rejects invalid published annotations and safely recovers draft text", () => {
    const bad = { ...note, titleAccent: "not in title", sections: [{ content: "Unfinished.", highlights: [], presentation: "metrics" }] };
    const result = validatePublishRequest({ schemaVersion: 1, note: bad });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.map((issue) => issue.path)).toEqual(expect.arrayContaining(["note.titleAccent", "note.sections[0].presentation"]));
    const recovered = readDocument({ ...document, note: bad }).note;
    expect(recovered?.titleAccent).toBeUndefined();
    expect(recovered?.sections).toEqual([{ content: "Unfinished.", highlights: [] }]);
  });
});


describe("U3 layout policy", () => {
  it("restricts generated roles but never changes section text or the original note", () => {
    const before = JSON.stringify(note);
    for (const style of Object.keys(LAYOUT_PRESENTATIONS) as Array<keyof typeof LAYOUT_PRESENTATIONS>) {
      const result = restrictGeneratedPresentation(note, style);
      expect(result.sections.map(section => section.content)).toEqual(note.sections.map(section => section.content));
      expect(result.titleAccent).toBe(note.titleAccent);
      expect(result.sections.every(section => section.presentation === undefined || allowsPresentation(style, section.presentation))).toBe(true);
      expect(validatePublishRequest({ schemaVersion: 1, note: result, appearance: { layout: style } }).ok).toBe(true);
    }
    expect(restrictGeneratedPresentation(note, "editorial")).toBe(note);
    expect(JSON.stringify(note)).toBe(before);
    expect(allowsPresentation("classic-cornell", "comparison")).toBe(false);
    expect(allowsPresentation("free-journal", "card-grid")).toBe(true);
    expect(allowsPresentation("free-journal", "columns")).toBe(false);
    expect(allowsPresentation("minimal", "columns-2-1")).toBe(true);
    expect(allowsPresentation("minimal", "unknown")).toBe(false);
  });
});
