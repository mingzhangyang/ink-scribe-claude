import { recordLayout } from "../../analytics/creation.ts";
import { forwardRef, useCallback, useLayoutEffect, useMemo, useState, type CSSProperties } from "react";
import type { DoodleSpec } from "../../../shared/doodle.ts";
import type { DiagramBlock } from "../../../shared/diagram.ts";
import type { NoteStructure } from "../../../shared/note.ts";
import { TEMPLATE_DEFAULT_THEME } from "../../../shared/themes.ts";
import { ACCENTS, byId, highlightColors, PAGE_SIZES, PAGE_WIDTH } from "../../config/appearance.ts";
import { resolveCanvasAppearance } from "../../../shared/editorial-theme.ts";
import { builtinDoodle } from "../../doodles/library.ts";
import type { Settings } from "../../state/store.ts";
import { StickerLayer } from "../../stickers/StickerLayer.tsx";
import type { StickerItem } from "../../stickers/types.ts";
import { LAYOUTS } from "./layouts.tsx";
import { PendingDiagramContext } from "./DiagramBlock.tsx";
import { labelsFor } from "./parts.tsx";
import { useNoteFit, type NoteFitState } from "./useNoteFit.ts";

type Props = {
  note: NoteStructure;
  /** Editor-only unsaved diagrams; never present in a published viewer. */
  pendingDiagramBlocks?: readonly DiagramBlock[];
  settings: Settings;
  stickers: StickerItem[];
  aiDoodle: DoodleSpec | null;
  selectedStickerId: string | null;
  interactive: boolean;
  displayScale: number;
  onSelectSticker: (id: string | null) => void;
  onChangeSticker: (id: string, patch: Partial<StickerItem>, transactionKey?: string) => void;
  onRemoveSticker: (id: string) => void;
  onFitChange?: (fit: NoteFitState) => void;
};

export function pageHeightFor(settings: Settings): number | null {
  return byId(PAGE_SIZES, settings.pageSize).height;
}

export function resolveDoodle(note: NoteStructure, settings: Settings, aiDoodle: DoodleSpec | null): DoodleSpec | null {
  switch (settings.doodleMode) {
    case "none":
      return null;
    case "ai":
      return aiDoodle ?? builtinDoodle(note.doodleTheme ?? settings.doodleTheme);
    case "theme":
      return builtinDoodle(settings.doodleTheme);
    case "auto":
      return note.doodleSpec ?? builtinDoodle(note.doodleTheme ?? TEMPLATE_DEFAULT_THEME.general);
  }
}

/**
 * 笔记画布。预览与导出使用同一个 DOM 节点：显示时由外层容器整体缩放，
 * 导出时直接对该节点按 1x/2x/3x 渲染，保证字体、贴纸位置和旋转完全一致。
 */
export const NotePage = forwardRef<HTMLDivElement, Props>(function NotePage(
  { note, pendingDiagramBlocks, settings: authoredSettings, stickers, aiDoodle, selectedStickerId, interactive, displayScale, onSelectSticker, onChangeSticker, onRemoveSticker, onFitChange },
  ref,
) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const fit = useNoteFit(node, note, authoredSettings, aiDoodle);
  const settings = fit.settings;
  useLayoutEffect(() => {
    onFitChange?.(fit);
    if (interactive) recordLayout(note, fit.status);
  }, [fit, onFitChange, interactive, note]);
  const height = pageHeightFor(settings);
  const canvas = resolveCanvasAppearance(settings);
  const labels = useMemo(() => labelsFor(note), [note]);
  const doodle = useMemo(() => resolveDoodle(note, settings, aiDoodle), [note, settings, aiDoodle]);
  const Layout = LAYOUTS[settings.layout];
  const minHeight = height ?? byId(PAGE_SIZES, "a4").height ?? 1188;

  // 长图的高度随内容变化：测量实际高度，让贴纸的拖动范围覆盖整页
  const [measuredHeight, setMeasuredHeight] = useState(minHeight);
  const setRefs = useCallback(
    (element: HTMLDivElement | null) => {
      setNode(element);
      if (typeof ref === "function") ref(element);
      else if (ref) ref.current = element;
    },
    [ref],
  );
  useLayoutEffect(() => {
    if (!node || height) return;
    const update = () => setMeasuredHeight(node.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, height]);

  const style = {
    width: PAGE_WIDTH,
    height: height ?? undefined,
    minHeight,
    ...canvas.variables,
    "--paper": canvas.background,
    "--paper-line": canvas.paperLine,
    "--ink": canvas.ink,
    "--accent": byId(ACCENTS, settings.accent).color,
    ...(settings.multiHighlight
      ? Object.fromEntries(highlightColors(settings.accent, true, ACCENTS.length).map((color, i) => [`--hl-${i}`, color]))
      : {}),
    "--hand-font": canvas.fontStack,
    "--fs": `${settings.fontSize}px`,
    "--lh": settings.lineHeight,
    "--ls": `${settings.letterSpacing}em`,
    "--jit": settings.naturalness,
    "--rule": `${Math.round(settings.fontSize * settings.lineHeight)}px`,
  } as CSSProperties;

  return (
    <div
      ref={setRefs}
      // 界面是中文，笔记可能是英文：按笔记内容标注语言，读屏软件才能用正确的发音朗读
      lang={labels.lang}
      aria-busy={fit.status === "pending"}
      data-render-status={fit.status}
      data-diagrams-unapplied={pendingDiagramBlocks?.length ? "true" : undefined}
      data-page-size={settings.pageSize}
      data-editorial-theme={settings.layout === "editorial" ? canvas.editorialTheme : undefined}
      data-canvas-theme={canvas.editorialTheme}
      data-preset-paper={canvas.usePresetPaper ? "true" : undefined}
      data-typography={canvas.typography}
      data-render-expanded={fit.expanded}
      className={`note-page paper-${canvas.paperId} layout-${settings.layout}${height ? "" : " is-long"}`}
      style={style}
      onPointerDown={(event) => {
        if (interactive && !(event.target as HTMLElement).closest(".sticker")) onSelectSticker(null);
      }}
    >
      <PendingDiagramContext.Provider value={pendingDiagramBlocks ?? []}>
        <Layout note={note} labels={labels} seed={settings.seed} naturalness={canvas.typography === "handwriting" ? settings.naturalness : 0} decorationNaturalness={settings.naturalness} doodle={doodle} />
      </PendingDiagramContext.Provider>
      <StickerLayer
        stickers={stickers}
        selectedId={selectedStickerId}
        interactive={interactive}
        displayScale={displayScale}
        pageHeight={height ?? measuredHeight}
        naturalness={settings.naturalness}
        seed={settings.seed}
        onSelect={onSelectSticker}
        onChange={onChangeSticker}
        onRemove={onRemoveSticker}
      />
    </div>
  );
});
