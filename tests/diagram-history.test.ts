import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { NoteStructure } from "../shared/note.ts";
import { editorialFromNote } from "../shared/editorial.ts";
import { nativeEditorialNote } from "../shared/native-editorial.ts";
import { canDuplicateSection, duplicateSection, insertDiagram, removeSection, reorderSection, setDiagramCaption, updateTemplateParams } from "../src/diagrams/editor.ts";
import { DEFAULT_SETTINGS, useNoteStore } from "../src/state/store.ts";

function original(): NoteStructure {
  return {
    title: "Undoable diagrams", cues: [],
    sections: [{ heading: "Section", content: "Geometry", highlights: [] }],
    summary: "Done",
  };
}

describe("D3 history: bounded and document-scoped", () => {
  beforeEach(() => {
    useNoteStore.setState({ note: original(), diagramUndo: [], diagramRedo: [], diagramTransaction: null });
  });
  afterEach(() => {
    useNoteStore.setState({ note: null, diagramUndo: [], diagramRedo: [], diagramTransaction: null });
  });

  it("records one immutable snapshot for each committed diagram command and supports redo", () => {
    const store = useNoteStore.getState();
    const previous = original();
    store.updateDiagram((note) => insertDiagram(note, 0, "inclined-plane"));
    const inserted = useNoteStore.getState().note;
    expect(inserted?.diagrams).toHaveLength(1);
    expect(useNoteStore.getState().diagramUndo.map((entry) => entry.note)).toEqual([previous]);
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().note).toEqual(previous);
    expect(useNoteStore.getState().diagramRedo).toHaveLength(1);
    useNoteStore.getState().redoDiagram();
    expect(useNoteStore.getState().note).toEqual(inserted);
  });

  it("does not store no-op geometry changes and invalidates redo on new edits", () => {
    useNoteStore.getState().updateDiagram((note) => note);
    expect(useNoteStore.getState().diagramUndo).toHaveLength(0);
    useNoteStore.getState().updateDiagram((note) => insertDiagram(note, 0, "number-line"));
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().diagramRedo).toHaveLength(1);
    useNoteStore.getState().updateDiagram((note) => insertDiagram(note, 0, "right-triangle"));
    expect(useNoteStore.getState().diagramRedo).toHaveLength(0);
    expect(useNoteStore.getState().diagramUndo).toHaveLength(1);
  });

  it("bounds the shared history and preserves earlier diagram edits across text changes", () => {
    useNoteStore.getState().updateDiagram((note) => insertDiagram(note, 0, "number-line"));
    for (let i = 0; i < 45; i++) {
      useNoteStore.getState().updateDiagram((note) => setDiagramCaption(note, 0, "Revision " + i));
    }
    expect(useNoteStore.getState().diagramUndo).toHaveLength(30);
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().diagramRedo).toHaveLength(1);
    const previousTitle = useNoteStore.getState().note?.title;
    useNoteStore.getState().updateNote((note) => ({ ...note, title: "Another title" }));
    expect(useNoteStore.getState().diagramUndo).toHaveLength(30);
    expect(useNoteStore.getState().diagramRedo).toHaveLength(0);
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().note?.title).toBe(previousTitle);
    expect(useNoteStore.getState().note?.diagrams?.[0].caption).toBe("Revision 43");
  });

  it("clears history when another document is loaded", () => {
    useNoteStore.getState().updateDiagram((note) => insertDiagram(note, 0, "right-triangle"));
    expect(useNoteStore.getState().diagramUndo).toHaveLength(1);
    const replacement = { ...original(), title: "New note" };
    useNoteStore.getState().loadShared({ note: replacement, settings: DEFAULT_SETTINGS, stickers: [], doodle: null });
    expect(useNoteStore.getState().note).toEqual(replacement);
    expect(useNoteStore.getState().diagramUndo).toHaveLength(0);
    expect(useNoteStore.getState().diagramRedo).toHaveLength(0);
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().note).toEqual(replacement);
  });
});


// A slider emits many input events during one gesture. It must never evict older
// unrelated undo steps from the bounded 30-entry history.
describe("diagram slider transactions", () => {
  it("coalesces forty live angle updates into one undo step", () => {
    useNoteStore.setState({ note: original(), diagramUndo: [], diagramRedo: [], diagramTransaction: null });
    useNoteStore.getState().updateDiagram((note) => insertDiagram(note, 0, "inclined-plane"));
    for (let thetaDeg = 5; thetaDeg <= 45; thetaDeg++) {
      useNoteStore.getState().updateDiagram((note) =>
        updateTemplateParams(note, 0, "inclined-plane", { thetaDeg }), "angle-gesture");
    }
    expect(useNoteStore.getState().diagramUndo).toHaveLength(2);
    useNoteStore.getState().endDiagramTransaction();
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().note?.diagrams?.[0].params).toMatchObject({ thetaDeg: 30 });
    useNoteStore.getState().redoDiagram();
    expect(useNoteStore.getState().note?.diagrams?.[0].params).toMatchObject({ thetaDeg: 45 });
  });

  it("keeps separate gestures as separate undo steps and resets on unrelated edits", () => {
    useNoteStore.setState({ note: original(), diagramUndo: [], diagramRedo: [], diagramTransaction: null });
    useNoteStore.getState().updateDiagram((note) => insertDiagram(note, 0, "inclined-plane"));
    const angle = (thetaDeg: number) => (note: NoteStructure) =>
      updateTemplateParams(note, 0, "inclined-plane", { thetaDeg });
    useNoteStore.getState().updateDiagram(angle(31), "range");
    useNoteStore.getState().updateDiagram(angle(32), "range");
    useNoteStore.getState().endDiagramTransaction();
    useNoteStore.getState().updateDiagram(angle(33), "range");
    expect(useNoteStore.getState().diagramUndo).toHaveLength(3);
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().diagramTransaction).toBeNull();
    expect(useNoteStore.getState().note?.diagrams?.[0].params).toMatchObject({ thetaDeg: 32 });
    useNoteStore.getState().updateNote((note) => ({ ...note, title: "Changed title" }));
    expect(useNoteStore.getState().diagramTransaction).toBeNull();
    expect(useNoteStore.getState().diagramUndo).toHaveLength(3);
  });
});


describe("U2 shared content history", () => {
  beforeEach(() => {
    useNoteStore.setState({ note: original(), diagramUndo: [], diagramRedo: [], diagramTransaction: null, historyNavigation: 0 });
  });
  afterEach(() => {
    useNoteStore.setState({ note: null, diagramUndo: [], diagramRedo: [], diagramTransaction: null });
  });
  it("coalesces typing until blur, and treats different fields as separate edits", () => {
    const edit = (title: string) => useNoteStore.getState().updateNote(note => ({ ...note, title }), "title");
    edit("A"); edit("AB"); edit("ABC");
    expect(useNoteStore.getState().diagramUndo).toHaveLength(1);
    useNoteStore.getState().endDiagramTransaction();
    edit("ABCD");
    useNoteStore.getState().updateNote(note => ({ ...note, summary: "Edited summary" }), "summary");
    expect(useNoteStore.getState().diagramUndo).toHaveLength(3);
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().note?.summary).toBe("Done");
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().note?.title).toBe("ABC");
    useNoteStore.getState().undoDiagram();
    expect(useNoteStore.getState().note).toEqual(original());
    expect(useNoteStore.getState().historyNavigation).toBe(3);
    useNoteStore.getState().redoDiagram();
    expect(useNoteStore.getState().note?.title).toBe("ABC");
    expect(useNoteStore.getState().historyNavigation).toBe(4);
  });
  it("keeps diagram ownership atomic across section movement and deletion", () => {
    const store = useNoteStore.getState();
    store.updateNote(note => ({ ...note, sections: [...note.sections, { heading: "Second", content: "Text", highlights: [] }] }));
    store.updateDiagram(note => insertDiagram(note, 0, "number-line"));
    const before = useNoteStore.getState().note;
    store.updateNote(note => reorderSection(note, 0, 1));
    const reordered = useNoteStore.getState().note;
    expect(reordered?.diagrams?.[0].afterSection).toBe(1);
    store.updateNote(note => removeSection(note, 1));
    expect(useNoteStore.getState().note?.diagrams ?? []).toHaveLength(0);
    store.undoDiagram();
    expect(useNoteStore.getState().note).toEqual(reordered);
    store.undoDiagram();
    expect(useNoteStore.getState().note).toEqual(before);
    store.redoDiagram(); store.redoDiagram();
    expect(useNoteStore.getState().note?.sections).toHaveLength(1);
  });
  it("duplicates a complete section with independent diagrams and respects limits", () => {
    const store = useNoteStore.getState();
    store.updateDiagram(note => insertDiagram(note, 0, "number-line"));
    const before = useNoteStore.getState().note!;
    expect(canDuplicateSection(before, 0)).toBe(true);
    store.updateNote(note => duplicateSection(note, 0));
    const copied = useNoteStore.getState().note!;
    expect(copied.sections).toHaveLength(2);
    expect(copied.sections[1]).toEqual(copied.sections[0]);
    expect(copied.sections[1]).not.toBe(copied.sections[0]);
    expect(copied.diagrams?.map(diagram => diagram.afterSection)).toEqual([0, 1]);
    const first = copied.diagrams?.[0], second = copied.diagrams?.[1];
    expect(first?.template === "number-line" && second?.template === "number-line" && first.params !== second.params).toBe(true);
    expect(canDuplicateSection(copied, 0)).toBe(false);
    expect(duplicateSection(copied, 0)).toBe(copied);
    store.undoDiagram();
    expect(useNoteStore.getState().note).toBe(before);
    store.redoDiagram();
    expect(useNoteStore.getState().note).toBe(copied);
  });
  it("does not store no-op text changes or mix history across native conversion", () => {
    const store = useNoteStore.getState();
    store.updateNote(note => ({ ...note }));
    expect(useNoteStore.getState().diagramUndo).toHaveLength(0);
    store.updateNote(note => ({ ...note, title: "Edited title" }));
    store.updateNote(note => nativeEditorialNote(editorialFromNote(note), note));
    expect(useNoteStore.getState().note?.editorialDocument).toBeDefined();
    expect(useNoteStore.getState().diagramUndo).toHaveLength(0);
    store.undoDiagram();
    expect(useNoteStore.getState().note?.editorialDocument).toBeDefined();
  });
});
