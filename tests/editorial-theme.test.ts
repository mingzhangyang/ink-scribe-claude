import { describe, expect, it } from "vitest";
import { EDITORIAL_FONTS, EDITORIAL_PALETTE, fontLoadWeights, resolveCanvasAppearance } from "../shared/editorial-theme.ts";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../shared/settings.ts";
import { validatePublishAppearance, validatePublishedContent } from "../shared/publishing.ts";
import { byId, PAPERS, INKS, usedFamilies } from "../shared/appearance.ts";

describe("editorial theme", () => {
  const settings = { ...DEFAULT_SETTINGS, paper: "kraft" as const, ink: "green" as const };
  it("uses the vintage palette without changing notebook preferences", () => {
    const original = { ...settings, layout: "editorial" as const };
    const before = JSON.stringify(original);
    expect(resolveCanvasAppearance(original)).toMatchObject({
      editorialTheme: "classic", paperId: "ivory", background: EDITORIAL_PALETTE.paper,
      ink: EDITORIAL_PALETTE.ink, paperLine: "transparent",
      families: [EDITORIAL_FONTS.serif, EDITORIAL_FONTS.sans],
    });
    expect(JSON.stringify(original)).toBe(before);
    expect(resolveCanvasAppearance({ ...original, layout: "minimal" })).toMatchObject({
      paperId: "kraft", background: byId(PAPERS, "kraft").base, ink: byId(INKS, "green").color,
      families: usedFamilies(settings.zhFont, settings.enFont),
    });
  });
  it("uses custom paper and ink with print fonts", () => {
    expect(resolveCanvasAppearance({ ...settings, layout: "editorial", editorialTheme: "custom" })).toMatchObject({
      editorialTheme: "custom", paperId: "kraft", background: byId(PAPERS, "kraft").base,
      ink: byId(INKS, "green").color, families: [EDITORIAL_FONTS.serif, EDITORIAL_FONTS.sans],
    });
    expect(fontLoadWeights(EDITORIAL_FONTS.serif)).toEqual([400, 600, 700, 800]);
    expect(fontLoadWeights(EDITORIAL_FONTS.sans)).toEqual([400, 600, 700, 800]);
    expect(fontLoadWeights("Kalam")).toEqual([400]);
  });
  it("defaults older documents without relaxing other fields", () => {
    expect(sanitizeSettings({ layout: "editorial" }).editorialTheme).toBe("classic");
    expect(sanitizeSettings({ editorialTheme: "bad" }).editorialTheme).toBe("classic");
    expect(sanitizeSettings({ editorialTheme: "custom" }).editorialTheme).toBe("custom");
    expect(validatePublishAppearance({ layout: "editorial", editorialTheme: "custom" }).ok).toBe(true);
    expect(validatePublishAppearance({ editorialTheme: "bad" }).ok).toBe(false);
    const old: Partial<typeof DEFAULT_SETTINGS> = { ...DEFAULT_SETTINGS };
    delete old.editorialTheme;
    const note = { title: "Title", cues: [], sections: [{ content: "Body", highlights: [] }], summary: "" };
    const result = validatePublishedContent({ note, settings: old, stickers: [] });
    expect(result.ok && result.value.settings.editorialTheme).toBe("classic");
    delete old.fontSize;
    expect(validatePublishedContent({ note, settings: old, stickers: [] }).ok).toBe(false);
  });
});
