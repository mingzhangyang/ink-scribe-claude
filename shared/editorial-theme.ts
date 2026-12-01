import { byId, fontStack, INKS, PAPERS, usedFamilies } from "./appearance.ts";
import type { Settings } from "./settings.ts";

/** Theme is presentation only, not part of the editorial content contract. */
export const EDITORIAL_THEMES = ["classic", "custom"] as const;
export type EditorialThemeId = (typeof EDITORIAL_THEMES)[number];
export const DEFAULT_EDITORIAL_THEME: EditorialThemeId = "classic";
export const EDITORIAL_FONTS = {
  serif: "Noto Serif SC Variable",
  sans: "Noto Sans SC Variable",
} as const;
export const EDITORIAL_WEIGHTS = [400, 600, 700, 800] as const;
export const EDITORIAL_PALETTE = { paper: "#FAF7EF", ink: "#28221B" } as const;

/** One effective appearance for preview, fit, and all export entry points.
 * Notebook preferences remain untouched on switching layouts. */
export function resolveCanvasAppearance(settings: Pick<Settings, "layout" | "paper" | "ink" | "zhFont" | "enFont" | "editorialTheme">) {
  const paper = byId(PAPERS, settings.paper);
  const editorial = settings.layout === "editorial";
  const theme = editorial ? settings.editorialTheme ?? DEFAULT_EDITORIAL_THEME : undefined;
  const classic = theme === "classic";
  return {
    editorialTheme: theme,
    paperId: classic ? "ivory" as const : paper.id,
    background: classic ? EDITORIAL_PALETTE.paper : paper.base,
    paperLine: classic ? "transparent" : paper.lineColor,
    ink: classic ? EDITORIAL_PALETTE.ink : byId(INKS, settings.ink).color,
    fontStack: editorial ? `"${EDITORIAL_FONTS.serif}", serif` : fontStack(settings.zhFont, settings.enFont),
    families: editorial ? [EDITORIAL_FONTS.serif, EDITORIAL_FONTS.sans] : usedFamilies(settings.zhFont, settings.enFont),
  };
}

export function fontLoadWeights(family: string): readonly number[] {
  return family === EDITORIAL_FONTS.serif || family === EDITORIAL_FONTS.sans ? EDITORIAL_WEIGHTS : [400];
}
