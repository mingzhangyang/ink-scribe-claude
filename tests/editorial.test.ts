import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { editorialFromNote, isEditorialDocument, EDITORIAL_LIMITS, type EditorialDocument } from "../shared/editorial.ts";
import type { NoteStructure } from "../shared/note.ts";
import { validatePublishRequest } from "../shared/publishing.ts";
import { EditorialDocumentView } from "../src/components/editorial/EditorialDocumentView.tsx";
import { LAYOUTS } from "../src/components/note/layouts.tsx";
import { labelsFor } from "../src/components/note/parts.tsx";
import { STYLES } from "../shared/options.ts";
import { allowsPresentation } from "../shared/editorial-composition.ts";

const note: NoteStructure = {
  title: "原始标题",
  date: "2026-11-30",
  cues: [{ keyword: "线索一", note: "原始线索" }],
  sections: [
    { heading: "段落标题", content: "原文内容\n- 第二行", highlights: ["原文"] },
    { content: "不带标题的段落", highlights: [] },
  ],
  diagrams: [{ afterSection: 0, template: "right-triangle", params: { legRatio: 1 }, caption: "图示" }],
  summary: "原始总结",
};

const card = { title: "Card title", body: "Card body" };
const fixture: EditorialDocument = {
  kind: "editorial", schemaVersion: 1, language: "en",
  blocks: [
    { id: "h", type: "hero", title: [{ text: "Editorial " }, { text: "title", tone: "accent" }], eyebrow: "FIELD NOTE", subtitle: "Subtitle" },
    { id: "c", type: "columns", ratio: "1:2", columns: [
      [{ id: "left", type: "callout", title: "Key", text: "Left", tone: "accent" }],
      [{ id: "right", type: "paragraph", text: "Right column", highlights: ["Right"] }],
    ] },
    { id: "sh", type: "section-header", title: "Section", number: "01", eyebrow: "METHOD" },
    { id: "cg", type: "card-grid", columns: 4, items: [card, card, card, card] },
    { id: "st", type: "steps", items: [card, card, card, card] },
    { id: "m", type: "metrics", items: [{ value: "12", label: "Example metric" }] },
    { id: "cmp", type: "comparison", items: [card, card] },
    { id: "q", type: "quote", text: "Example quote", attribution: "Author" },
    { id: "d", type: "diagram", diagram: { afterSection: 0, template: "right-triangle", params: { legRatio: 1 } } },
    { id: "rule", type: "divider" },
  ],
};

describe("E1 editorial contract", () => {
  it("accepts every supported module and round-trips JSON", () => {
    expect(isEditorialDocument(fixture)).toBe(true);
    expect(isEditorialDocument(JSON.parse(JSON.stringify(fixture)))).toBe(true);
  });

  it("rejects invalid versions, unknown keys, unsafe layout properties and invalid module types", () => {
    expect(isEditorialDocument({ ...fixture, schemaVersion: 2 })).toBe(false);
    expect(isEditorialDocument({ ...fixture, theme: "arbitrary" })).toBe(false);
    const hero = fixture.blocks[0];
    for (const block of [
      { id: "x", type: "html", html: "<script>alert(1)</script>" },
      { id: "x", type: "paragraph", text: "Hello", style: { background: "url(https://example.com)" } },
      { id: "x", type: "card-grid", columns: 5, items: [card] },
      { id: "x", type: "comparison", items: [card] },
      { id: "x", type: "diagram", diagram: { afterSection: 0, template: "right-triangle", params: { legRatio: 99 } } },
      { id: "x", type: "paragraph", text: "x".repeat(EDITORIAL_LIMITS.body + 1) },
      { id: "x", type: "hero", title: [{ text: "Second hero" }] },
      { id: "h", type: "divider" },
      { id: "x", type: "columns", ratio: "equal", columns: [[{ id: "a", type: "columns", ratio: "equal", columns: [] }], [{ id: "b", type: "divider" }]] },
    ]) {
      expect(isEditorialDocument({ ...fixture, blocks: [hero, block] })).toBe(false);
    }
  });

  it("rejects non-string coordinate-plane quadrants without coercion", () => {
    const documentFor = (quadrants: unknown) => ({
      ...fixture, blocks: [fixture.blocks[0], {
        id: "plane", type: "diagram", diagram: {
          afterSection: 0, template: "coordinate-plane", params: { grid: true, quadrants },
        },
      }],
    });
    for (const quadrants of ["all", "first"]) expect(isEditorialDocument(documentFor(quadrants))).toBe(true);
    for (const quadrants of [["all"], ["first"], null, 1, "invalid"]) {
      expect(isEditorialDocument(documentFor(quadrants))).toBe(false);
    }
  });

  it("counts authored diagram captions and every primitive display field in the text budget", () => {
    const paragraphs = Array.from({ length: 25 }, (_, i) => ({
      id: "p" + i, type: "paragraph", text: "p".repeat(900),
    }));
    const prefix = [
      { id: "h", type: "hero", title: [{ text: "H" }] },
      ...paragraphs.slice(0, 13),
      { id: "columns", type: "columns", ratio: "equal", columns: [paragraphs.slice(13, 19), paragraphs.slice(19)] },
    ];
    const labels = Array.from({ length: 36 }, () => ({
      type: "label", at: [500, 375], text: "📝".repeat(40),
    }));
    const display = "l".repeat(40);
    const variants = [
      { type: "label", at: [500, 375], text: display },
      { type: "line", from: [100, 100], to: [200, 200], label: display },
      { type: "arrow", from: [100, 100], to: [200, 200], label: display },
      { type: "arc", center: [500, 375], radius: 100, startDeg: 0, sweepDeg: 90, label: display },
    ];
    // 1 + 25 * 900 + 37 * 40 + 19 = 24,000 Unicode code points.
    for (const primitive of variants) {
      const documentFor = (caption: string) => ({ ...fixture, blocks: [...prefix, {
        id: "diagram", type: "diagram", diagram: { afterSection: 0, caption, primitives: [...labels, primitive] },
      }] });
      expect(isEditorialDocument(documentFor("c".repeat(19)))).toBe(true);
      expect(isEditorialDocument(documentFor("c".repeat(20)))).toBe(false);
    }
    const templateCaptionFor = (caption: string) => ({ ...fixture, blocks: [...prefix, {
      id: "diagram", type: "diagram", diagram: { afterSection: 0, primitives: [...labels, variants[0]] },
    }, {
      id: "template", type: "diagram", diagram: { afterSection: 0, template: "right-triangle", params: { legRatio: 1 }, caption },
    }] });
    expect(isEditorialDocument(templateCaptionFor("c".repeat(19)))).toBe(true);
    expect(isEditorialDocument(templateCaptionFor("c".repeat(20)))).toBe(false);
  });

  it("bounds block counts, aggregate text and duplicate IDs across columns", () => {
    const hero = fixture.blocks[0];
    expect(isEditorialDocument({ ...fixture, blocks: [hero, ...Array.from({ length: 24 }, (_, i) => ({ type: "divider", id: "x" + i }))] })).toBe(false);
    const column = (prefix: string) => Array.from({ length: 6 }, (_, i) => ({ type: "divider", id: prefix + i }));
    const groups = Array.from({ length: 6 }, (_, i) => ({
      id: "g" + i, type: "columns", ratio: "equal", columns: [column("l" + i + "-"), column("r" + i + "-")],
    }));
    expect(isEditorialDocument({ ...fixture, blocks: [hero, ...groups] })).toBe(false);
    expect(isEditorialDocument({ ...fixture, blocks: [hero, { type: "columns", id: "x", ratio: "equal", columns: [column("a"), column("a")] }] })).toBe(false);
    const longCards = Array.from({ length: 8 }, () => ({ title: "t", body: "a".repeat(600) }));
    expect(isEditorialDocument({ ...fixture, blocks: [hero, ...Array.from({ length: 6 }, (_, i) => ({
      type: "card-grid", id: "g" + i, columns: 2, items: longCards,
    }))] })).toBe(false);
  });

  it("adapts legacy notes deterministically without inventing or losing content", () => {
    const before = JSON.stringify(note);
    const converted = editorialFromNote(note);
    expect(isEditorialDocument(converted)).toBe(true);
    expect(converted).toEqual(editorialFromNote(note));
    expect(converted.language).toBe("zh");
    expect(converted.blocks.map((block) => block.type)).toEqual(["hero", "card-grid", "section-header", "paragraph", "diagram", "paragraph", "callout"]);
    expect(converted.blocks[0]).toMatchObject({ title: [{ text: note.title }], date: note.date });
    expect(converted.blocks[1]).toMatchObject({ title: "线索", items: [{ title: "线索一", body: "原始线索" }] });
    expect(converted.blocks[3]).toMatchObject({ text: note.sections[0].content, highlights: ["原文"] });
    const diagram = converted.blocks[4];
    expect(diagram.type === "diagram" && diagram.diagram).toBe(note.diagrams![0]);
    expect(converted.blocks[5]).toMatchObject({ text: note.sections[1].content });
    expect(converted.blocks[6]).toMatchObject({ text: note.summary });
    expect(JSON.stringify(note)).toBe(before);
  });

  it("retains v1 publication compatibility and accepts only the new appearance enum, not native blocks", () => {
    for (const layout of ["hybrid-cornell", "classic-cornell", "free-journal", "minimal", "editorial"]) {
      expect(validatePublishRequest({ schemaVersion: 1, note, appearance: { layout } }).ok).toBe(true);
    }
    expect(validatePublishRequest({ schemaVersion: 1, note: fixture }).ok).toBe(false);
  });
});

describe("E1 renderer", () => {
  it("renders every module through one deterministic component without interpreting text as HTML", () => {
    const document: EditorialDocument = {
      ...fixture,
      blocks: [...fixture.blocks, { id: "literal", type: "paragraph", text: "<img src=x onerror=alert(1)>" }],
    };
    expect(isEditorialDocument(document)).toBe(true);
    const render = () => renderToStaticMarkup(createElement(EditorialDocumentView, { document, seed: 42 }));
    const html = render();
    expect(html).toBe(render());
    for (const block of document.blocks) {
      expect(html).toContain('data-editorial-block="' + block.type + '"');
    }
    expect(html).toContain("editorial-ratio-1-2");
    expect(html).toContain("editorial-grid-4");
    expect(html).toContain("editorial-emphasis");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<img src=x");
  });
});


describe("U3 shared notebook modules", () => {
  const semantic: NoteStructure = {
    title: "Knowledge in context", titleAccent: "context",
    cues: [{ keyword: "Recall", note: "Recall hint" }],
    sections: [
      { heading: "Procedure", content: "1. Prepare: Read source.\n2. Review: Verify result.", highlights: [], presentation: "steps" },
      { heading: "Data", content: "Count: 12\nRate: 90%", highlights: [], presentation: "metrics" },
      { heading: "Comparison", content: "Draft: Editable text.\nImage: Fixed layout.", highlights: [], presentation: "comparison" },
      { content: "First complete paragraph.\n\nSecond complete paragraph.", highlights: [], presentation: "columns-2-1" },
      { content: "Keep this source sentence.", highlights: [], presentation: "quote" },
      { content: "Plain highlighted text.", highlights: ["highlighted"] },
    ],
    summary: "Keep the original conclusion.",
  };
  it.each(STYLES)("renders supported roles and keeps original text in %s", layout => {
    const before = JSON.stringify(semantic);
    const render = () => renderToStaticMarkup(createElement(LAYOUTS[layout], {
      note: semantic, labels: labelsFor(semantic), seed: 10, naturalness: 0, doodle: null,
    }));
    const html = render();
    expect(html).toBe(render());
    expect(JSON.stringify(semantic)).toBe(before);
    for (const text of ["Read source.", "Verify result.", "12", "90%", "Editable text.", "Fixed layout.", "First complete paragraph.", "Second complete paragraph.", "Keep this source sentence.", "highlighted", "Keep the original conclusion."])
      expect(html).toContain(text);
    expect(html).toContain('data-content-id="section:0"');
    expect(html).toContain('data-editorial-block="steps"');
    expect(html).toContain('data-editorial-block="metrics"');
    expect(html).toContain('data-editorial-block="quote"');
    expect(html.includes('data-editorial-block="comparison"')).toBe(allowsPresentation(layout, "comparison"));
    expect(html.includes('data-editorial-block="columns"')).toBe(allowsPresentation(layout, "columns-2-1"));
    if (layout !== "editorial") {
      expect(html).toContain("data-title-text");
      expect(html).not.toContain('data-content-id="native:');
      expect(html).toContain("notebook-module");
    }
  });
});
