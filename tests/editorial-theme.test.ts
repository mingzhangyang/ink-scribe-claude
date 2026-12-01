import { describe, expect, it } from "vitest";
import { STYLES } from "../shared/options.ts";
import { CANVAS_THEMES, TYPOGRAPHY_MODES, EDITORIAL_FONTS, EDITORIAL_PALETTE, EDITORIAL_THEMES, EDITORIAL_THEME_PRESETS, editorialThemeVariables, fontLoadWeights, resolveCanvasAppearance } from "../shared/editorial-theme.ts";
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "../shared/settings.ts";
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

describe("U1 shared appearance", () => {
  const settings = { ...DEFAULT_SETTINGS, paper: "kraft" as const, ink: "green" as const };
  it("keeps legacy settings absent and preserves the existing layout-specific defaults", () => {
    expect(sanitizeSettings(settings)).toEqual(settings);
    for (const layout of STYLES) {
      const old = resolveCanvasAppearance({ ...settings, layout, editorialTheme: "technology" });
      expect(old.typography).toBe(layout === "editorial" ? "print" : "handwriting");
      expect(old.editorialTheme).toBe(layout === "editorial" ? "technology" : undefined);
    }
  });
  it("uses each explicit theme in all five layouts without changing authored settings", () => {
    for (const canvasTheme of EDITORIAL_THEMES) for (const layout of STYLES) {
      const authored = { ...settings, layout, canvasTheme };
      const before = JSON.stringify(authored);
      const canvas = resolveCanvasAppearance(authored);
      expect(canvas.editorialTheme).toBe(canvasTheme);
      expect(canvas.usePresetPaper).toBe(canvasTheme !== "custom");
      expect(canvas.background).toBe(canvasTheme === "custom" ? byId(PAPERS, settings.paper).base : EDITORIAL_THEME_PRESETS[canvasTheme].palette.paper);
      expect(canvas.variables["--editorial-accent"]).toBe(EDITORIAL_THEME_PRESETS[canvasTheme].palette.accent);
      expect(JSON.stringify(authored)).toBe(before);
      expect(sanitizeSettings(authored)).toEqual(authored);
    }
    expect(resolveCanvasAppearance({ ...settings, canvasTheme: "original" }).editorialTheme).toBeUndefined();
    expect(resolveCanvasAppearance({ ...settings, layout: "editorial", canvasTheme: "original", editorialTheme: "technology" }).editorialTheme).toBe("classic");
  });
  it("resolves handwriting, print and mixed font roles and their export manifests for every layout", () => {
    const hand = usedFamilies(settings.zhFont, settings.enFont);
    const print = [EDITORIAL_FONTS.serif, EDITORIAL_FONTS.sans];
    for (const layout of STYLES) {
      const authored: Settings = { ...settings, layout, canvasTheme: "modern" };
      const handwritten = resolveCanvasAppearance({ ...authored, typography: "handwriting" });
      expect(handwritten.families).toEqual(hand);
      expect(handwritten.variables["--editorial-display"]).toBe(handwritten.fontStack);
      expect(handwritten.variables["--editorial-title-weight"]).toBe("400");
      const printed = resolveCanvasAppearance({ ...authored, typography: "print" });
      expect(printed.families).toEqual(print);
      expect(printed.fontStack).toContain(EDITORIAL_FONTS.sans);
      const mixed = resolveCanvasAppearance({ ...authored, typography: "mixed" });
      expect(mixed.families).toEqual([...hand, ...print]);
      expect(mixed.fontStack).toBe(printed.fontStack);
      expect(mixed.variables["--canvas-display"]).toBe(handwritten.fontStack);
      expect(mixed.variables["--editorial-display"]).toBe(handwritten.fontStack);
    }
  });
  it("overrides theme paper and ink while rebasing surfaces and preserving theme geometry", () => {
    const authored = { ...settings, layout: "editorial" as const, canvasTheme: "technology" as const, customPaperInk: true };
    const canvas = resolveCanvasAppearance(authored);
    expect(canvas).toMatchObject({ paperId: "kraft", background: byId(PAPERS, "kraft").base, ink: byId(INKS, "green").color, usePresetPaper: false });
    expect(canvas.variables["--editorial-surface"]).toContain("var(--paper)");
    expect(canvas.variables["--editorial-accent"]).toContain("var(--ink)");
    expect(canvas.variables["--editorial-card-radius"]).toBe(EDITORIAL_THEME_PRESETS.technology.flow.cardRadius);
    expect(resolveCanvasAppearance({ ...authored, customPaperInk: false }).background).toBe(EDITORIAL_THEME_PRESETS.technology.palette.paper);
  });
  it("adds closed optional preferences to both publication schemas without requiring them for old snapshots", () => {
    for (const schema of [PUBLISH_COMPONENT_SCHEMAS.Appearance, PUBLISH_COMPONENT_SCHEMAS.Settings]) {
      expect(schema.properties?.canvasTheme.enum).toEqual([...CANVAS_THEMES]);
      expect(schema.properties?.typography.enum).toEqual([...TYPOGRAPHY_MODES]);
      expect(schema.required).not.toContain("canvasTheme");
      expect(schema.required).not.toContain("typography");
      expect(schema.required).not.toContain("customPaperInk");
    }
    expect(validatePublishAppearance({ canvasTheme: "technology", typography: "mixed", customPaperInk: true }).ok).toBe(true);
    expect(validatePublishAppearance({ canvasTheme: "bad" }).ok).toBe(false);
    expect(validatePublishAppearance({ typography: "bad" }).ok).toBe(false);
    expect(validatePublishAppearance({ customPaperInk: "yes" }).ok).toBe(false);
    expect(sanitizeSettings({ canvasTheme: "bad", typography: "bad", customPaperInk: "yes" })).toEqual(DEFAULT_SETTINGS);
    const note = { title: "Title", cues: [], sections: [{ content: "Body", highlights: [] }], summary: "" };
    const snapshot = { note, settings: { ...settings, canvasTheme: "oriental", typography: "mixed", customPaperInk: true }, stickers: [] };
    expect(validatePublishedContent(snapshot)).toEqual({ ok: true, value: snapshot });
  });
});
