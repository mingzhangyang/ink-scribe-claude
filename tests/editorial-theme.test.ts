import { describe, expect, it } from "vitest";
import { EDITORIAL_FONTS, EDITORIAL_PALETTE, EDITORIAL_THEMES, EDITORIAL_THEME_PRESETS, editorialThemeVariables, fontLoadWeights, resolveCanvasAppearance } from "../shared/editorial-theme.ts";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../shared/settings.ts";
import { PUBLISH_COMPONENT_SCHEMAS, validatePublishAppearance, validatePublishedContent } from "../shared/publishing.ts";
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

describe("E6-A theme registry and wire contract", () => {
  const settings = { ...DEFAULT_SETTINGS, layout: "editorial" as const, paper: "kraft" as const, ink: "green" as const };
  it("advertises every theme through the shared OpenAPI appearance and settings schemas", () => {
    for (const schema of [PUBLISH_COMPONENT_SCHEMAS.Appearance, PUBLISH_COMPONENT_SCHEMAS.Settings]) {
      expect(schema.properties?.editorialTheme.enum).toEqual([...EDITORIAL_THEMES]);
    }
    expect(validatePublishAppearance({ editorialTheme: "__proto__" }).ok).toBe(false);
    expect(validatePublishAppearance({ editorialTheme: "modern", css: "color:red" }).ok).toBe(false);
  });
  it.each(EDITORIAL_THEMES)("resolves %s without altering content or notebook preferences", (theme) => {
    const authored = { ...settings, editorialTheme: theme };
    const canvas = resolveCanvasAppearance(authored);
    const tokens = editorialThemeVariables(theme);
    const preset = EDITORIAL_THEME_PRESETS[theme];
    expect(sanitizeSettings(authored)).toEqual(authored);
    expect(validatePublishAppearance({ layout: "editorial", editorialTheme: theme }).ok).toBe(true);
    expect(canvas.editorialTheme).toBe(theme);
    expect(canvas.background).toBe(theme === "custom" ? byId(PAPERS, "kraft").base : preset.palette.paper);
    expect(canvas.ink).toBe(theme === "custom" ? byId(INKS, "green").color : preset.palette.ink);
    expect(canvas.fontStack).toContain(EDITORIAL_FONTS[preset.type.body]);
    expect(tokens["--editorial-display"]).toContain(EDITORIAL_FONTS[preset.type.display]);
    expect(tokens["--editorial-title-weight"]).toBe(String(preset.type.titleWeight));
    expect(tokens["--editorial-card-radius"]).toBe(preset.flow.cardRadius);
    expect(new Set(preset.palette.chart).size).toBe(6);
    expect(preset.palette.chart.every((color, i) => /^#[0-9a-f]{6}$/i.test(color) && tokens["--editorial-chart-" + (i + 1)] === color)).toBe(true);
    expect(resolveCanvasAppearance({ ...authored, layout: "minimal" })).toEqual(resolveCanvasAppearance({ ...settings, layout: "minimal" }));
  });
  it("defines six distinct typography and geometry systems, not only six palettes", () => {
    const presets = EDITORIAL_THEMES.filter((id) => id !== "custom").map((id) => EDITORIAL_THEME_PRESETS[id]);
    expect(new Set(presets.map((theme) => JSON.stringify(theme.type))).size).toBe(6);
    expect(new Set(presets.map((theme) => JSON.stringify(theme.flow))).size).toBe(6);
    expect(new Set(presets.map((theme) => theme.palette.paper)).size).toBe(6);
  });
});
