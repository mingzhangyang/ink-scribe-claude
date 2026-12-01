import { isOneOf, STYLES, type NoteStyle } from "./options.ts";
import { CANVAS_THEMES, DEFAULT_EDITORIAL_THEME, EDITORIAL_THEMES, TYPOGRAPHY_MODES, type CanvasThemeId, type EditorialThemeId, type TypographyMode } from "./editorial-theme.ts";
import { DOODLE_THEMES, type DoodleTheme } from "./themes.ts";
import {
  ACCENTS,
  EN_FONTS,
  INKS,
  PAGE_SIZES,
  PAPERS,
  ZH_FONTS,
  type AccentId,
  type EnFontId,
  type InkId,
  type PageSizeId,
  type PaperId,
  type ZhFontId,
} from "./appearance.ts";

export const DOODLE_MODES = ["auto", "theme", "ai", "none"] as const;
export const OVERFLOW_POLICIES = ["expand", "error"] as const;

export type Settings = {
  layout: NoteStyle;
  editorialTheme: EditorialThemeId;
  /** Optional U1 fields: missing values preserve old work exactly. */
  canvasTheme?: CanvasThemeId;
  typography?: TypographyMode;
  customPaperInk?: boolean;
  paper: PaperId;
  zhFont: ZhFontId;
  enFont: EnFontId;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  ink: InkId;
  accent: AccentId;
  /** Color highlights in turn through the palette across the whole note, starting from the accent. */
  multiHighlight: boolean;
  /** 0–1，控制手写抖动、旋转与墨色深浅变化的幅度。 */
  naturalness: number;
  pageSize: PageSizeId;
  /** Fit fixed pages first; expand preserves all content, error blocks an overflowing export. */
  overflow: (typeof OVERFLOW_POLICIES)[number];
  doodleMode: (typeof DOODLE_MODES)[number];
  doodleTheme: DoodleTheme;
  seed: number;
};

export const DEFAULT_SETTINGS: Settings = {
  layout: "hybrid-cornell",
  editorialTheme: DEFAULT_EDITORIAL_THEME,
  paper: "grid",
  zhFont: "lxgw",
  enFont: "kalam",
  fontSize: 19,
  lineHeight: 1.75,
  letterSpacing: 0.02,
  ink: "blue",
  accent: "yellow",
  multiHighlight: false,
  naturalness: 0.55,
  pageSize: "a4",
  overflow: "expand",
  doodleMode: "auto",
  doodleTheme: "lightbulb",
  seed: 7,
};

const ids = <T extends { id: string }>(list: readonly T[]) => list.map((item) => item.id) as T["id"][];

function pick<T extends string>(values: readonly T[], value: unknown, fallback: T): T {
  return isOneOf(values, value) ? value : fallback;
}

function range(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

/**
 * 校验本地保存的外观偏好。旧版本或被篡改的数据中出现的未知取值会回退为默认值，
 * 避免因为一项无效设置导致整个页面无法渲染。
 */
export function sanitizeSettings(raw: unknown): Settings {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    layout: pick(STYLES, r.layout, d.layout),
    editorialTheme: pick(EDITORIAL_THEMES, r.editorialTheme, d.editorialTheme),
    ...(isOneOf(CANVAS_THEMES, r.canvasTheme) ? { canvasTheme: r.canvasTheme } : {}),
    ...(isOneOf(TYPOGRAPHY_MODES, r.typography) ? { typography: r.typography } : {}),
    ...(typeof r.customPaperInk === "boolean" ? { customPaperInk: r.customPaperInk } : {}),
    paper: pick(ids(PAPERS), r.paper, d.paper),
    zhFont: pick(ids(ZH_FONTS), r.zhFont, d.zhFont),
    enFont: pick(ids(EN_FONTS), r.enFont, d.enFont),
    fontSize: range(r.fontSize, 12, 28, d.fontSize),
    lineHeight: range(r.lineHeight, 1.3, 2.4, d.lineHeight),
    letterSpacing: range(r.letterSpacing, -0.02, 0.15, d.letterSpacing),
    ink: pick(ids(INKS), r.ink, d.ink),
    accent: pick(ids(ACCENTS), r.accent, d.accent),
    multiHighlight: typeof r.multiHighlight === "boolean" ? r.multiHighlight : d.multiHighlight,
    naturalness: range(r.naturalness, 0, 1, d.naturalness),
    pageSize: pick(ids(PAGE_SIZES), r.pageSize, d.pageSize),
    overflow: pick(OVERFLOW_POLICIES, r.overflow, d.overflow),
    doodleMode: pick(DOODLE_MODES, r.doodleMode, d.doodleMode),
    doodleTheme: pick(DOODLE_THEMES, r.doodleTheme, d.doodleTheme),
    seed: typeof r.seed === "number" && Number.isSafeInteger(r.seed) ? r.seed : d.seed,
  };
}
