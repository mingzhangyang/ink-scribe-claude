import { describe, expect, it } from "vitest";
import { applyModuleFields, moduleFieldsFor, serializeModuleFields, type ModuleFields } from "../shared/editorial-edit.ts";
import type { NoteSection } from "../shared/note.ts";

const section: NoteSection = { content: "Revenue: 12\nCost: 4", highlights: [] };
const itemFields = (title: string): ModuleFields => ({
  kind: "items", items: [{ title, body: "12" }, { title: "Cost", body: "4" }],
});
const bulletTitles = ["- Revenue", "* Revenue", "\u2022 Revenue", "\u00b7 Revenue"];

describe("structured editorial item round trips", () => {
  for (const role of ["card-grid", "comparison", "metrics"] as const) {
    it(`rejects labels that would lose a list marker in ${role}`, () => {
      for (const title of [...bulletTitles, "1. Revenue"]) {
        const fields = itemFields(title);
        expect(serializeModuleFields(role, fields)).toBeNull();
        expect(applyModuleFields(section, role, fields)).toBeNull();
      }
    });
    it(`preserves ordinary labels and literal non-list prefixes in ${role}`, () => {
      for (const title of ["Revenue", "Net revenue", "-Revenue", "3.14 Revenue"]) {
        const fields = itemFields(title);
        const next = applyModuleFields(section, role, fields);
        expect(next).not.toBeNull();
        expect(moduleFieldsFor(next!, role)).toEqual(fields);
      }
    });
    it(`keeps unchanged existing bullet content in ${role}`, () => {
      const original: NoteSection = { ...section, content: "- Revenue: 12\n* Cost: 4", presentation: role };
      expect(applyModuleFields(original, role, moduleFieldsFor(original, role))).toBe(original);
    });
  }
  it("preserves literal list-like step titles after the generated numbering", () => {
    for (const title of [...bulletTitles, "1. Revenue", "Revenue"]) {
      const fields = itemFields(title);
      const next = applyModuleFields(section, "steps", fields);
      expect(next?.content).toBe(`1. ${title}: 12\n2. Cost: 4`);
      expect(moduleFieldsFor(next!, "steps")).toEqual(fields);
    }
  });
});
