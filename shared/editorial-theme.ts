import { byId, fontStack, INKS, PAPERS, usedFamilies } from "./appearance.ts";
import type { Settings } from "./settings.ts";

/** Only a stable theme ID is persisted. All styling is trusted, application-owned data. */
export const EDITORIAL_THEMES = ["classic", "modern", "academic", "oriental", "technology", "knowledge", "custom"] as const;
export type EditorialThemeId = (typeof EDITORIAL_THEMES)[number];
/** Explicit shared selection. Absence preserves the legacy per-layout appearance. */
export const CANVAS_THEMES = ["original", ...EDITORIAL_THEMES] as const;
export type CanvasThemeId = (typeof CANVAS_THEMES)[number];
export const TYPOGRAPHY_MODES = ["auto", "handwriting", "print", "mixed"] as const;
export type TypographyMode = (typeof TYPOGRAPHY_MODES)[number];
export const DEFAULT_EDITORIAL_THEME: EditorialThemeId = "classic";
export const EDITORIAL_FONTS = {
  serif: "Noto Serif SC Variable",
  sans: "Noto Sans SC Variable",
} as const;
export const EDITORIAL_WEIGHTS = [400, 600, 700, 800] as const;
export const EDITORIAL_PALETTE = { paper: "#FAF7EF", ink: "#28221B" } as const;

type FontRole = keyof typeof EDITORIAL_FONTS;
type ThemeDefinition = {
  palette: {
    paper: string; ink: string; accent: string; secondary: string; surface: string;
    warm: string; cool: string; rule: string; muted: string;
    contrastBackground: string; contrastInk: string;
    /** Ordered categorical palette for future native chart modules. */
    chart: readonly [string, string, string, string, string, string];
    highlightStrength: string;
  };
  type: {
    body: FontRole; display: FontRole; label: FontRole; number: FontRole;
    titleSize: string; titleWeight: 600 | 700 | 800; titleSpacing: string;
    sectionSize: string; sectionWeight: 600 | 700 | 800; cardWeight: 600 | 700 | 800;
    labelSpacing: string; numberSize: string;
  };
  flow: {
    pagePadding: string; gap: string; gridGap: string; columnGap: string; innerGap: string;
    heroAlign: "left" | "center"; heroPadding: string; heroRule: string;
    sectionRule: string; sectionLeading: string; sectionInset: string;
    cardTop: string; cardRadius: string; cardPadding: string; cardShadow: string;
    metricShadow: string; panelRadius: string; calloutRadius: string; panelAlign: "left" | "center";
    divider: string;
  };
};

const classic: ThemeDefinition = {
  palette: { ...EDITORIAL_PALETTE, accent: "#a94f20", secondary: "#35698a", surface: "#fffefb",
    warm: "#f4e9d8", cool: "#e9eff2", rule: "#ddd4c5", muted: "#706459",
    contrastBackground: "var(--ink)", contrastInk: "var(--paper)", highlightStrength: "48%",
    chart: ["#a94f20", "#35698a", "#557348", "#946b3c", "#855e83", "#52616b"] },
  type: { body: "serif", display: "serif", label: "sans", number: "serif", titleSize: "3.15em",
    titleWeight: 800, titleSpacing: "-0.025em", sectionSize: "1.5em", sectionWeight: 700,
    cardWeight: 700, labelSpacing: "0.13em", numberSize: "2.05em" },
  flow: { pagePadding: "38px 42px 36px", gap: "1.05em", gridGap: "0.65em", columnGap: "0.9em", innerGap: "0.7em",
    heroAlign: "center", heroPadding: "0.35em 0 1.05em", heroRule: "none",
    sectionRule: "1px solid var(--editorial-rule)", sectionLeading: "none", sectionInset: "0",
    cardTop: "3px solid var(--editorial-accent)", cardRadius: "0.42em", cardPadding: "0.72em 0.7em",
    cardShadow: "0 3px 8px rgba(49, 39, 25, 0.06)", metricShadow: "0 3px 8px rgba(49, 39, 25, 0.05)",
    panelRadius: "0.42em", calloutRadius: "0.28em", panelAlign: "center", divider: "1px solid var(--editorial-rule)" },
};

/** Full print systems, sharing a base without duplicating the renderer or adding fonts.
 * Custom deliberately retains the E2 paper/ink and print geometry. */
export const EDITORIAL_THEME_PRESETS: Readonly<Record<EditorialThemeId, ThemeDefinition>> = {
  classic,
  modern: {
    palette: { paper: "#f8fafb", ink: "#18252e", accent: "#155b8a", secondary: "#326c65",
      surface: "#ffffff", warm: "#eaf1f8", cool: "#e6f1ee", rule: "#c9d5dd", muted: "#51616d",
      contrastBackground: "#18252e", contrastInk: "#f8fafb", highlightStrength: "48%",
      chart: ["#155b8a", "#326c65", "#ad642c", "#765d91", "#b34e68", "#586b7d"] },
    type: { ...classic.type, body: "sans", display: "sans", number: "sans", titleSize: "2.8em", titleWeight: 700,
      titleSpacing: "-0.035em", sectionSize: "1.3em", sectionWeight: 600, cardWeight: 600, labelSpacing: "0.08em", numberSize: "2.2em" },
    flow: { ...classic.flow, pagePadding: "48px 52px 44px", gap: "1.25em", gridGap: "0.85em", columnGap: "1.1em", innerGap: "0.9em",
      heroAlign: "left", heroPadding: "0.35em 0 1.15em", heroRule: "1px solid var(--editorial-rule)",
      sectionRule: "none", cardTop: "1px solid var(--editorial-rule)", cardRadius: "0.6em", cardPadding: "0.9em",
      cardShadow: "none", metricShadow: "none", panelRadius: "0.6em", calloutRadius: "0.45em", panelAlign: "left" },
  },
  academic: {
    palette: { paper: "#fbfaf6", ink: "#222d38", accent: "#294e73", secondary: "#496452",
      surface: "#ffffff", warm: "#e8edf2", cool: "#e9eee8", rule: "#aebbc5", muted: "#515d68",
      contrastBackground: "#e3e9ef", contrastInk: "#222d38", highlightStrength: "40%",
      chart: ["#294e73", "#496452", "#a06a38", "#7d536f", "#6d7479", "#a34e40"] },
    type: { ...classic.type, titleSize: "2.45em", titleWeight: 700, titleSpacing: "-0.015em",
      sectionSize: "1.25em", sectionWeight: 700, number: "sans", numberSize: "1.8em", labelSpacing: "0.09em" },
    flow: { ...classic.flow, pagePadding: "42px 52px 40px", gap: "0.82em", gridGap: "0.6em", columnGap: "1.05em", innerGap: "0.55em",
      heroAlign: "left", heroPadding: "0 0 0.85em", heroRule: "3px double var(--editorial-accent)",
      sectionRule: "1px solid var(--editorial-accent)", cardTop: "1px solid var(--editorial-rule)", cardRadius: "0",
      cardPadding: "0.65em", cardShadow: "none", metricShadow: "none", panelRadius: "0", calloutRadius: "0",
      panelAlign: "left", divider: "1px dashed var(--editorial-rule)" },
  },
  oriental: {
    palette: { paper: "#f5f0e4", ink: "#283b35", accent: "#9b3d36", secondary: "#376859",
      surface: "#fffaf0", warm: "#f0e1d7", cool: "#e4ebe2", rule: "#b6b7a4", muted: "#53635a",
      contrastBackground: "#293e36", contrastInk: "#f5f0e4", highlightStrength: "42%",
      chart: ["#9b3d36", "#376859", "#936b31", "#55728a", "#775977", "#5b6558"] },
    type: { ...classic.type, titleSize: "3.35em", titleWeight: 700, titleSpacing: "0.065em",
      sectionSize: "1.45em", sectionWeight: 600, labelSpacing: "0.22em", numberSize: "1.95em" },
    flow: { ...classic.flow, pagePadding: "54px 58px 48px", gap: "1.32em", gridGap: "0.85em", columnGap: "1.15em", innerGap: "0.95em",
      heroPadding: "0.55em 0 1.35em", heroRule: "3px double var(--editorial-rule)",
      sectionRule: "1px solid var(--editorial-rule)", sectionLeading: "3px solid var(--editorial-accent)", sectionInset: "0.45em",
      cardTop: "1px solid var(--editorial-rule)", cardRadius: "0.1em", cardPadding: "0.9em 1em",
      cardShadow: "none", metricShadow: "none", panelRadius: "0.1em", calloutRadius: "0.1em", divider: "3px double var(--editorial-rule)" },
  },
  technology: {
    palette: { paper: "#101c2c", ink: "#e9f2fa", accent: "#77d9f5", secondary: "#b9a7ff",
      surface: "#1a2b40", warm: "#223c50", cool: "#272e4b", rule: "#47627b", muted: "#afc1d3",
      contrastBackground: "#263e56", contrastInk: "#f0f7ff", highlightStrength: "16%",
      chart: ["#77d9f5", "#b9a7ff", "#75e0b5", "#ffbf7d", "#f49fbd", "#b4c8e3"] },
    type: { ...classic.type, body: "sans", display: "sans", number: "sans", titleSize: "2.8em",
      titleSpacing: "-0.02em", sectionSize: "1.35em", sectionWeight: 600, labelSpacing: "0.16em", numberSize: "2.3em" },
    flow: { ...classic.flow, pagePadding: "44px 46px 40px", gap: "1em", gridGap: "0.75em", columnGap: "0.95em",
      heroAlign: "left", heroPadding: "0.35em 0 0.95em", heroRule: "2px solid var(--editorial-accent)",
      sectionRule: "1px solid var(--editorial-rule)", sectionLeading: "3px solid var(--editorial-accent)", sectionInset: "0.45em",
      cardTop: "2px solid var(--editorial-accent)", cardRadius: "0.18em", cardPadding: "0.8em",
      cardShadow: "0 3px 10px rgba(0, 0, 0, 0.25)", metricShadow: "none", panelRadius: "0.18em", calloutRadius: "0.18em",
      panelAlign: "left", divider: "1px dashed var(--editorial-rule)" },
  },
  knowledge: {
    palette: { paper: "#f7f3fb", ink: "#302a43", accent: "#6847a0", secondary: "#176d67",
      surface: "#ffffff", warm: "#eee5fa", cool: "#e2f1ed", rule: "#d6c9e6", muted: "#605472",
      contrastBackground: "#4d367b", contrastInk: "#ffffff", highlightStrength: "46%",
      chart: ["#6847a0", "#176d67", "#a56327", "#b44e72", "#366ca1", "#596c45"] },
    type: { ...classic.type, body: "sans", display: "sans", number: "sans", titleSize: "2.65em",
      titleSpacing: "-0.025em", sectionSize: "1.45em", cardWeight: 700, labelSpacing: "0.06em", numberSize: "2.25em" },
    flow: { ...classic.flow, pagePadding: "40px 44px 38px", gap: "1.12em", gridGap: "0.8em", columnGap: "1em", innerGap: "0.8em",
      heroPadding: "0.4em 0 0.85em", sectionRule: "none", sectionLeading: "5px solid var(--editorial-accent)", sectionInset: "0.5em",
      cardTop: "4px solid var(--editorial-accent)", cardRadius: "0.85em", cardPadding: "0.9em",
      cardShadow: "0 4px 12px rgba(70, 42, 110, 0.10)", metricShadow: "0 4px 12px rgba(70, 42, 110, 0.08)",
      panelRadius: "0.85em", calloutRadius: "0.65em", divider: "2px dotted var(--editorial-rule)" },
  },
  custom: {
    ...classic,
    palette: { ...classic.palette, paper: "var(--paper)", ink: "var(--ink)",
      surface: "color-mix(in srgb, var(--paper) 70%, white)", warm: "color-mix(in srgb, var(--paper) 88%, var(--editorial-accent) 12%)",
      cool: "color-mix(in srgb, var(--paper) 90%, var(--editorial-secondary) 10%)",
      rule: "var(--ink-faint)", muted: "color-mix(in srgb, var(--ink) 80%, var(--paper))" },
  },
};

const printStack = (role: FontRole) => `"${EDITORIAL_FONTS[role]}", ${role === "serif" ? "serif" : "sans-serif"}`;

/** Same trusted CSS tokens for the artboard and theme-selector thumbnails.
 * No arbitrary CSS, colors or fonts are accepted from a document or agent. */
export function editorialThemeVariables(id: EditorialThemeId): Record<string, string> {
  const { palette: p, type: t, flow: f } = EDITORIAL_THEME_PRESETS[id];
  return {
    "--editorial-accent": p.accent, "--editorial-secondary": p.secondary, "--editorial-surface": p.surface,
    "--editorial-warm": p.warm, "--editorial-cool": p.cool, "--editorial-rule": p.rule, "--editorial-muted": p.muted,
    "--editorial-contrast-bg": p.contrastBackground, "--editorial-contrast-ink": p.contrastInk,
    "--editorial-highlight-strength": p.highlightStrength,
    ...Object.fromEntries(p.chart.map((color, i) => [`--editorial-chart-${i + 1}`, color])),
    "--editorial-body": printStack(t.body), "--editorial-display": printStack(t.display),
    "--editorial-label": printStack(t.label), "--editorial-number-font": printStack(t.number),
    "--editorial-title-size": t.titleSize, "--editorial-title-weight": String(t.titleWeight), "--editorial-title-spacing": t.titleSpacing,
    "--editorial-section-size": t.sectionSize, "--editorial-section-weight": String(t.sectionWeight),
    "--editorial-card-weight": String(t.cardWeight), "--editorial-label-spacing": t.labelSpacing, "--editorial-number-size": t.numberSize,
    "--editorial-page-padding": f.pagePadding, "--editorial-gap": f.gap, "--editorial-grid-gap": f.gridGap,
    "--editorial-column-gap": f.columnGap, "--editorial-inner-gap": f.innerGap, "--editorial-hero-align": f.heroAlign,
    "--editorial-hero-padding": f.heroPadding, "--editorial-hero-rule": f.heroRule, "--editorial-section-rule": f.sectionRule,
    "--editorial-section-leading": f.sectionLeading, "--editorial-section-inset": f.sectionInset,
    "--editorial-card-top": f.cardTop, "--editorial-card-radius": f.cardRadius, "--editorial-card-padding": f.cardPadding,
    "--editorial-card-shadow": f.cardShadow, "--editorial-metric-shadow": f.metricShadow,
    "--editorial-panel-radius": f.panelRadius, "--editorial-callout-radius": f.calloutRadius,
    "--editorial-panel-align": f.panelAlign, "--editorial-divider": f.divider,
  };
}

/** Explicit theme choices travel with the work; legacy documents retain their
 * original notebook settings or their independently chosen editorial theme. */
export function selectedCanvasTheme(settings: Pick<Settings, "layout" | "editorialTheme" | "canvasTheme">): CanvasThemeId {
  return settings.canvasTheme ?? (settings.layout === "editorial" ? settings.editorialTheme ?? DEFAULT_EDITORIAL_THEME : "original");
}

/** One effective appearance for preview, fit, sharing and every export path. */
export function resolveCanvasAppearance(settings: Pick<Settings, "layout" | "paper" | "ink" | "zhFont" | "enFont" | "editorialTheme" | "canvasTheme" | "typography" | "customPaperInk">) {
  const paper = byId(PAPERS, settings.paper);
  const selected = selectedCanvasTheme(settings);
  const theme = selected === "original" ? (settings.layout === "editorial" ? DEFAULT_EDITORIAL_THEME : undefined) : selected;
  const preset = theme && theme !== "custom" ? EDITORIAL_THEME_PRESETS[theme] : undefined;
  const usePresetPaper = !!preset && !settings.customPaperInk;
  const typography = !settings.typography || settings.typography === "auto"
    ? (settings.layout === "editorial" ? "print" : "handwriting") : settings.typography;
  const type = EDITORIAL_THEME_PRESETS[theme ?? DEFAULT_EDITORIAL_THEME].type;
  const hand = fontStack(settings.zhFont, settings.enFont);
  const body = typography === "handwriting" ? hand : printStack(type.body);
  const display = typography === "print" ? printStack(type.display) : hand;
  const label = typography === "handwriting" ? hand : printStack(type.label);
  const number = typography === "handwriting" ? hand : printStack(type.number);
  const ink = usePresetPaper && preset ? preset.palette.ink : byId(INKS, settings.ink).color;
  const variables: Record<string, string> = theme ? editorialThemeVariables(theme) : {};
  if (preset && settings.customPaperInk) {
    // The existing paper and ink catalog is light-paper/dark-ink. Rebase the
    // palette when overriding a dark theme, rather than leaving pale text on
    // white cards or cyan headings on pale paper.
    Object.assign(variables, {
      "--editorial-accent": "color-mix(in srgb, var(--ink) 70%, " + preset.palette.accent + " 30%)",
      "--editorial-secondary": "color-mix(in srgb, var(--ink) 70%, " + preset.palette.secondary + " 30%)",
      "--editorial-surface": "color-mix(in srgb, var(--paper) 80%, white)",
      "--editorial-warm": "color-mix(in srgb, var(--paper) 90%, var(--editorial-accent) 10%)",
      "--editorial-cool": "color-mix(in srgb, var(--paper) 90%, var(--editorial-secondary) 10%)",
      "--editorial-rule": "color-mix(in srgb, var(--ink) 25%, var(--paper))",
      "--editorial-muted": "color-mix(in srgb, var(--ink) 80%, var(--paper))",
      "--editorial-contrast-bg": "var(--ink)", "--editorial-contrast-ink": "var(--paper)",
      "--editorial-highlight-strength": "42%",
    });
  }
  Object.assign(variables, {
    "--editorial-body": body, "--editorial-display": display,
    "--editorial-label": label, "--editorial-number-font": number,
    "--canvas-display": display,
    "--canvas-title-weight": typography === "print" ? String(type.titleWeight) : "400",
    "--canvas-section-weight": typography === "print" ? String(type.sectionWeight) : "400",
  });
  if (typography !== "print") {
    variables["--editorial-title-weight"] = "400";
    variables["--editorial-section-weight"] = "400";
  }
  if (typography === "handwriting") variables["--editorial-card-weight"] = "400";
  return {
    editorialTheme: theme,
    usePresetPaper,
    typography,
    variables,
    paperId: usePresetPaper ? "ivory" as const : paper.id,
    background: usePresetPaper && preset ? preset.palette.paper : paper.base,
    paperLine: usePresetPaper ? "transparent" : paper.lineColor,
    ink,
    fontStack: body,
    // Mixed works use both script families and both local print font families.
    families: [
      ...(typography !== "print" ? usedFamilies(settings.zhFont, settings.enFont) : []),
      ...(typography !== "handwriting" ? [EDITORIAL_FONTS.serif, EDITORIAL_FONTS.sans] : []),
    ],
  };
}

export function fontLoadWeights(family: string): readonly number[] {
  return family === EDITORIAL_FONTS.serif || family === EDITORIAL_FONTS.sans ? EDITORIAL_WEIGHTS : [400];
}
