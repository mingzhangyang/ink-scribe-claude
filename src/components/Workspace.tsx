import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { PAGE_WIDTH } from "../config/appearance.ts";
import { errorMessage, useT } from "../i18n/index.ts";
import { cancelGeneration, generateLocally, generateNote } from "../state/actions.ts";
import { useNoteStore } from "../state/store.ts";
import { unappliedNumberLineBlocks, useNumberLineDrafts } from "../diagrams/numberLineDrafts.ts";
import { CanvasHistoryButtons } from "./DiagramHistoryButtons.tsx";
import { NotePage, pageHeightFor } from "./note/NotePage.tsx";
import { NoteFitNotice, NoteFitStatus } from "./note/NoteFitStatus.tsx";
import { ShareButton } from "./ShareButton.tsx";
import type { NoteFitState } from "./note/useNoteFit.ts";

export function Workspace({ pageRef, fit, onFitChange, onEditInput, onToast }: {
  pageRef: RefObject<HTMLDivElement | null>;
  fit: NoteFitState | null;
  onFitChange: (fit: NoteFitState) => void;
  onEditInput: () => void;
  onToast: (message: string) => void;
}) {
  const note = useNoteStore((s) => s.note);
  const noteSerial = useNoteStore((s) => s.noteSerial);
  const numberLineDrafts = useNumberLineDrafts((s) => s.drafts);
  const settings = useNoteStore((s) => s.settings);
  const stickers = useNoteStore((s) => s.stickers);
  const aiDoodle = useNoteStore((s) => s.aiDoodle);
  const selectedStickerId = useNoteStore((s) => s.selectedStickerId);
  const status = useNoteStore((s) => s.status);
  const error = useNoteStore((s) => s.error);
  const source = useNoteStore((s) => s.source);
  const meta = useNoteStore((s) => s.meta);
  const selectSticker = useNoteStore((s) => s.selectSticker);
  const updateSticker = useNoteStore((s) => s.updateSticker);
  const removeSticker = useNoteStore((s) => s.removeSticker);
  const setSettings = useNoteStore((s) => s.setSettings);
  const clearError = useNoteStore((s) => s.clearError);
  // 历史的最后一步正好是“换成新生成的笔记”时，提示上一版还在；继续编辑后提示自然消失
  const replaced = useNoteStore((s) => {
    const last = s.diagramUndo[s.diagramUndo.length - 1];
    return last?.work ? last : null;
  });
  const undo = useNoteStore((s) => s.undoDiagram);
  const bringBackStickers = useNoteStore((s) => s.bringBackStickers);
  const [dismissedReplacement, setDismissedReplacement] = useState<typeof replaced>(null);
  const leftStickers = replaced && stickers.length === 0 ? replaced.stickers.length : 0;
  const hasInput = useNoteStore((s) => s.input.text.trim().length > 0);
  const detail = useNoteStore((s) => s.input.detail);
  const t = useT();

  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState(() => ({
    // The mobile toolbar constrains both axes. Keep the initial paper hidden
    // until the actual content area has been measured, avoiding a cropped
    // desktop-sized first frame while ResizeObserver is starting.
    width: PAGE_WIDTH - 32,
    height: 1200 - 32,
    scrollbar: 0,
    scrollbarBottom: 0,
    measured: false,
  }));
  const [zoom, setZoom] = useState<number | null>(null);
  const [pageHeight, setPageHeight] = useState(() => pageHeightFor(settings) ?? 1188);
  const fixedHeight = pageHeightFor(fit?.settings ?? settings);
  // 固定尺寸的页面完整显示在视口内；长图只按宽度适配
  const fitScale = Math.max(
    0.1,
    Math.min(1, viewport.width / PAGE_WIDTH, fixedHeight ? viewport.height / fixedHeight : Infinity),
  );
  const scale = zoom ?? fitScale;

  useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const measure = () => {
      // clientWidth/Height include padding; the fit must use the real artwork area.
      const style = getComputedStyle(element);
      if (!element.clientWidth || !element.clientHeight) return;
      setViewport({
        width: Math.max(0, element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
        height: Math.max(0, element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)),
        // 浮在画布右上角的缩放控件要避开竖向滚动条
        scrollbar: element.offsetWidth - element.clientWidth - element.clientLeft * 2,
        // 浮在画布底部的适配提示要避开放大后出现的横向滚动条
        scrollbarBottom: element.offsetHeight - element.clientHeight - element.clientTop * 2,
        measured: true,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const check = useCallback(() => {
    const page = pageRef.current;
    if (!page) return;
    setPageHeight(page.offsetHeight);
  }, [pageRef]);

  useLayoutEffect(() => {
    check();
  }, [check, note, settings, aiDoodle]);

  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const observer = new ResizeObserver(check);
    observer.observe(page);
    document.fonts?.addEventListener("loadingdone", check);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", check);
    };
  }, [check, pageRef, note]);

  // 原文仍在输入框中时，可以用“精简”档位重新整理来压缩内容
  const canCondense = hasInput && (source === "ai" || source === "local") && status !== "loading";
  function condense() {
    if (source !== "local") return retryConcisely();
    useNoteStore.getState().setInput({ detail: "concise" });
    generateLocally();
  }
  function retryConcisely() {
    useNoteStore.getState().setInput({ detail: "concise" });
    void generateNote();
  }

  if (!note) return null;

  return (
    <section className="workspace" aria-label={t.workspace.label}>
      {error ? (
        <div className="alert alert-error" role="alert">
          <div>
            <strong>{errorMessage(t, error)}</strong>
            {t.workspace.errorHints[error.code] ? <p>{t.workspace.errorHints[error.code]}</p> : null}
            <small>
              {t.workspace.errorCode(error.code)}
              {error.requestId ? t.workspace.requestId(error.requestId) : ""}
            </small>
          </div>
          <div className="alert-actions">
            {error.code === "AI_OUTPUT_TRUNCATED" && detail !== "concise" ? (
              <button type="button" className="btn btn-small" onClick={retryConcisely} title={t.workspace.condenseTitle}>
                {t.workspace.condense}
              </button>
            ) : (
              <button type="button" className="btn btn-small" onClick={() => void generateNote()}>
                {t.workspace.retry}
              </button>
            )}
            <button type="button" className="btn btn-small btn-secondary" onClick={generateLocally}>
              {t.workspace.localFallback}
            </button>
            <button type="button" className="btn btn-small btn-secondary" onClick={onEditInput}>
              {t.workspace.editInput}
            </button>
            <button type="button" className="icon-btn" onClick={clearError} aria-label={t.workspace.dismiss}>
              ×
            </button>
          </div>
        </div>
      ) : null}

      {replaced && replaced !== dismissedReplacement && status === "idle" ? (
        <div className="alert replaced-notice" role="status">
          <span>{leftStickers > 0 ? t.workspace.replacedWithoutStickers(leftStickers) : t.workspace.replaced}</span>
          <div className="alert-actions">
            <button type="button" className="btn btn-small btn-secondary" onClick={undo}>
              {t.workspace.restorePrevious}
            </button>
            {leftStickers > 0 ? (
              <button type="button" className="btn btn-small btn-secondary" onClick={bringBackStickers}>
                {t.workspace.bringBackStickers}
              </button>
            ) : null}
            <button type="button" className="icon-btn" onClick={() => setDismissedReplacement(replaced)} aria-label={t.workspace.dismiss}>
              ×
            </button>
          </div>
        </div>
      ) : null}

      <NoteFitStatus fit={fit} />
      {fit?.status === "overflow" && fixedHeight ? (
        <div className="alert alert-warn" role="status">
          <div className="alert-actions">
            <button type="button" className="btn btn-small btn-secondary" onClick={() => setSettings({ pageSize: "long" })}>
              {t.workspace.toLong}
            </button>
            {canCondense ? (
              <button type="button" className="btn btn-small btn-secondary" onClick={condense} title={t.workspace.condenseTitle}>
                {t.workspace.condense}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="canvas">
        <div className="workspace-status">
          {source === "sample" ? <span className="badge">{t.workspace.sample}</span> : null}
          {source === "local" ? <span className="badge badge-muted">{t.workspace.local}</span> : null}
          {source === "shared" ? <span className="badge badge-muted">{t.workspace.shared}</span> : null}
          {source === "ai" && meta ? (
            <span className="badge badge-ai" title={meta.condensed ? t.workspace.condensedTitle : t.workspace.model(meta.model)}>
              {meta.mock ? t.workspace.mock : meta.condensed ? t.workspace.condensed : t.workspace.ai((meta.latencyMs / 1000).toFixed(1))}
            </span>
          ) : null}
        </div>
        <div className="canvas-controls" style={{ right: 8 + viewport.scrollbar }}>
          <CanvasHistoryButtons />
          <div className="zoom-controls" role="group" aria-label={t.workspace.zoom}>
            <button type="button" className="icon-btn" onClick={() => setZoom(Math.max(0.1, Math.round((scale - 0.1) * 10) / 10))} aria-label={t.workspace.zoomOut}>
              −
            </button>
            <button type="button" className="zoom-value" onClick={() => setZoom(null)} title={t.workspace.fitWidth}>
              {Math.round(scale * 100)}%
            </button>
            <button type="button" className="icon-btn" onClick={() => setZoom(Math.min(1.6, Math.round((scale + 0.1) * 10) / 10))} aria-label={t.workspace.zoomIn}>
              +
            </button>
          </div>
        </div>
        <div className="viewport" ref={viewportRef}>
          <div className="page-frame" style={{ width: PAGE_WIDTH * scale, height: pageHeight * scale, visibility: viewport.measured ? undefined : "hidden" }}>
            <div className="page-scaler" style={{ transform: `scale(${scale})` }}>
              <NotePage
                ref={pageRef}
                note={note}
                pendingDiagramBlocks={unappliedNumberLineBlocks(note, noteSerial, numberLineDrafts)}
                settings={settings}
                stickers={stickers}
                aiDoodle={aiDoodle}
                selectedStickerId={selectedStickerId}
                interactive
                displayScale={scale}
                onSelectSticker={selectSticker}
                onChangeSticker={updateSticker}
                onRemoveSticker={removeSticker}
                onFitChange={onFitChange}
              />
            </div>
            {status === "loading" ? (
              <div className="loading-overlay" role="status" aria-live="polite">
                <div className="loading-card">
                  <span className="loading-pen" aria-hidden="true">
                    ✍️
                  </span>
                  <span>{t.workspace.loading}</span>
                  <button type="button" className="btn btn-small btn-secondary" onClick={cancelGeneration}>
                    {t.input.cancel}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
        <div className="fit-notice-anchor" style={{ paddingBottom: 12 + viewport.scrollbarBottom }}>
          <NoteFitNotice fit={fit} />
        </div>
        {/* 分享按钮浮在画布右下角，避开滚动条 */}
        <div
          className="share-anchor"
          style={{ "--share-right": `${16 + viewport.scrollbar}px`, "--share-bottom": `${16 + viewport.scrollbarBottom}px` } as CSSProperties}
        >
          <ShareButton pageRef={pageRef} fit={fit} onToast={onToast} />
        </div>
      </div>
    </section>
  );
}
