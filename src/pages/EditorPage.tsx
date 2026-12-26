import { CreationGuide } from "../components/CreationGuide.tsx";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PublicConfig } from "../../shared/api.ts";
import { locateEditorialBlock } from "../../shared/native-editorial.ts";
import { ApiRequestError, generateDoodle } from "../api.ts";
import { DraftBar } from "../components/DraftBar.tsx";
import { DeferredBoundary } from "../components/DeferredBoundary.tsx";
import { ExportPanel } from "../components/ExportPanel.tsx";
import { FileDropOverlay, isFileDrag } from "../components/FileDropOverlay.tsx";
import { InputPanel, InputTrigger } from "../components/InputPanel.tsx";
import { LibraryBar } from "../components/LibraryBar.tsx";
import { Sheet } from "../components/Sheet.tsx";
import { StylePanel } from "../components/StylePanel.tsx";
import { useFileImport } from "../components/useFileImport.ts";
import { Workspace } from "../components/Workspace.tsx";
import type { NoteFitState } from "../components/note/useNoteFit.ts";
import { errorMessage, useT } from "../i18n/index.ts";
import { SAMPLE_NOTE, SAMPLE_NOTE_EN } from "../samples.ts";
import { usePreferences } from "../state/preferences.ts";
import { useNoteStore } from "../state/store.ts";

const TABS = ["style", "stickers", "content", "export"] as const;
type TabId = (typeof TABS)[number];
const ContentEditor = lazy(() => import("../components/ContentEditor.tsx").then(m => ({ default: m.ContentEditor })));
const StickerPanel = lazy(() => import("../components/StickerPanel.tsx").then(m => ({ default: m.StickerPanel })));

/** 文字输入框有浏览器自带的撤销，快捷键留给它；滑块、勾选框等没有。 */
function isTextEntry(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.isContentEditable || target.matches("textarea, input:not([type=range], [type=checkbox], [type=radio], [type=button], [type=file])"));
}

export function EditorPage({ config, headerActions, onToast }: {
  config: PublicConfig;
  headerActions: HTMLElement | null;
  onToast: (message: string) => void;
}) {
  const mainRef = useRef<HTMLElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<TabId>("style");
  const [panelOpen, setPanelOpen] = useState(false);
  function openTab(id: TabId) {
    setTab(id);
    setPanelOpen(true);
  }
  const note = useNoteStore(s => s.note);
  const layout = useNoteStore(s => s.settings.layout);
  const noteSerial = useNoteStore(s => s.noteSerial);
  const historyNavigation = useNoteStore(s => s.historyNavigation);
  const [selection, setSelection] = useState<{ id: string; serial: number; history: number; jump: boolean; focus: boolean } | null>(null);
  const [contentReady, setContentReady] = useState(0);
  const onContentReady = useCallback(() => setContentReady(value => value + 1), []);
  const lastJump = useRef<typeof selection>(null);
  const currentSelection = selection?.serial === noteSerial ? selection : null;
  const native = note?.editorialDocument;
  const selectedId = native
    ? "native:" + (currentSelection?.id.startsWith("native:") && locateEditorialBlock(native, currentSelection.id.slice(7)) ? currentSelection.id.slice(7) : native.blocks[0].id)
    : currentSelection && currentSelection.history === historyNavigation && !currentSelection.id.startsWith("native:") ? currentSelection.id : undefined;
  function selectContent(id?: string, jump = true, focus = false) {
    if (!id) { setSelection(null); return; }
    if (!jump && id === selectedId) return;
    const state = useNoteStore.getState();
    state.endDiagramTransaction();
    setSelection({ id, serial: state.noteSerial, history: state.historyNavigation, jump, focus });
  }

  // Both document kinds use the same preview selection. The class is chrome
  // only (no layout change), and is stripped from image export snapshots.
  useLayoutEffect(() => {
    if (tab !== "content" || !selectedId || !pageRef.current) return;
    const matches = Array.from(pageRef.current.querySelectorAll<HTMLElement>("[data-content-id]"))
      .filter(el => el.dataset.contentId === selectedId);
    matches.forEach(el => el.classList.add("content-editor-selected"));
    return () => matches.forEach(el => el.classList.remove("content-editor-selected"));
  }, [tab, selectedId, note, layout]);

  // Tabs share one scrolling panel: start each at the top instead of the previous tab's offset.
  useLayoutEffect(() => {
    panelRef.current?.closest(".side-panel")?.scrollTo(0, 0);
  }, [tab]);

  // Only explicit location requests scroll; typing, history navigation and
  // ordinary focus changes must not pull the panel away from the user's field.
  useEffect(() => {
    if (tab !== "content" || !currentSelection?.jump || currentSelection.id !== selectedId || lastJump.current === currentSelection) return;
    const frame = requestAnimationFrame(() => {
      const targets = Array.from(panelRef.current?.querySelectorAll<HTMLElement>("[data-content-field]") ?? [])
        .filter(el => el.dataset.contentField === selectedId);
      const field = targets.at(-1);
      if (!field) return;
      lastJump.current = currentSelection;
      field.scrollIntoView({ block: field.classList.contains("section-editor") ? "start" : "center" });
      if (currentSelection.focus && !window.matchMedia("(max-width: 900px)").matches) {
        const control = field.matches("input, textarea") ? field
          : field.classList.contains("section-editor") ? field.querySelector<HTMLElement>(".editorial-module-controls select:not([disabled]), .editorial-module-controls textarea")
          : field.tagName === "FIELDSET" ? null : field.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled]), select:not([disabled])");
        control?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [tab, currentSelection, selectedId, contentReady]);
  const [fit, setFit] = useState<NoteFitState | null>(null);
  const [inputOpen, setInputOpen] = useState(false);
  // Mobile Safari shrinks/pans the visual viewport without resizing 100dvh.
  // Keep the inline editor inside that viewport, independently of the input sheet.
  useLayoutEffect(() => {
    const app = mainRef.current?.parentElement;
    const visual = window.visualViewport;
    if (!app || !visual || !panelOpen || inputOpen) return;
    const mobile = window.matchMedia("(max-width: 900px)");
    let frame = 0;
    let lastHeight = 0;
    function reset() {
      cancelAnimationFrame(frame);
      lastHeight = 0;
      app!.removeAttribute("data-editor-keyboard");
      app!.style.removeProperty("--editor-visible-height");
      app!.style.removeProperty("--editor-visible-top");
    }
    function revealField() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const panel = panelRef.current?.closest<HTMLElement>(".side-panel");
        const field = document.activeElement;
        if (!panel || !(field instanceof HTMLElement) || !panel.contains(field)) return;
        const bounds = panel.getBoundingClientRect();
        const heading = panel.querySelector(".mobile-panel-heading")?.getBoundingClientRect();
        const rect = field.getBoundingClientRect();
        const top = Math.max(bounds.top, heading?.bottom ?? bounds.top) + 8;
        const bottom = bounds.bottom - 8;
        // Only scroll the panel; scrollIntoView can pan the entire visual viewport.
        if (rect.top < top) panel.scrollTop += rect.top - top;
        else if (rect.bottom > bottom) panel.scrollTop += Math.min(rect.bottom - bottom, rect.top - top);
      });
    }
    function update() {
      const height = Math.floor(visual!.height);
      const layoutHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
      if (!mobile.matches || Math.abs(visual!.scale - 1) > 0.01 || layoutHeight - height < 80) {
        reset();
        return;
      }
      app!.style.setProperty("--editor-visible-height", `${height}px`);
      app!.style.setProperty("--editor-visible-top", `${Math.max(0, visual!.offsetTop)}px`);
      app!.dataset.editorKeyboard = "";
      if (height !== lastHeight) {
        lastHeight = height;
        revealField();
      }
    }
    function onFocus() {
      update();
      if (lastHeight) revealField();
    }
    update();
    visual.addEventListener("resize", update);
    visual.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    app.addEventListener("focusin", onFocus);
    return () => {
      visual.removeEventListener("resize", update);
      visual.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      app.removeEventListener("focusin", onFocus);
      reset();
    };
  }, [panelOpen, inputOpen]);
  const [pageDrop, setPageDrop] = useState(false);
  const { importState, importFile } = useFileImport();
  const hasNote = useNoteStore((s) => s.note !== null);
  const locale = usePreferences((s) => s.locale);
  const t = useT();

  useEffect(() => {
    // 首次打开时展示与界面语言一致的示例笔记；切换语言时，未经修改的示例笔记跟着切换。
    // 替换会重置状态、递增 noteSerial 并清除 AI 插图：生成中会丢弃生成结果，生成失败时会清掉错误提示与重试按钮，
    // 正在生成或已有 AI 插图时会丢掉插图，这些情况下保留原示例
    const { note, status, aiDoodle, settings, setResult } = useNoteStore.getState();
    const sample = locale === "en" ? SAMPLE_NOTE_EN : SAMPLE_NOTE;
    if (!note) {
      setResult(sample, null, "sample");
      return;
    }
    const untouchedSample = note !== sample && (note === SAMPLE_NOTE || note === SAMPLE_NOTE_EN);
    if (untouchedSample && status === "idle" && !aiDoodle && settings.doodleMode !== "ai") setResult(sample, null, "sample");
  }, [locale]);

  async function requestMainDoodle() {
    const { note, noteSerial } = useNoteStore.getState();
    const concept = (note?.doodlePrompt || note?.title || "").slice(0, 80);
    if (!concept) return;
    onToast(t.editor.doodleDrawing);
    try {
      const result = await generateDoodle(concept);
      // 等待期间用户可能已生成或载入了另一条笔记，此时丢弃结果
      if (useNoteStore.getState().noteSerial !== noteSerial) return;
      // 等待期间用户可能改选了“不显示插图”或内置主题，不能用结果覆盖新的选择
      if (useNoteStore.getState().settings.doodleMode !== "ai") return;
      useNoteStore.getState().setAiDoodle(result.doodle);
      onToast(t.editor.doodleUpdated);
    } catch (error) {
      onToast(error instanceof ApiRequestError ? errorMessage(t, error.detail) : t.editor.doodleFailed);
    }
  }

  // Ctrl/⌘+Z 撤销内容、贴纸与重新生成。弹窗内的按键不会冒泡到这里；示意图编辑器自己处理过的按键已阻止默认行为
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) || isTextEntry(event.target)) return;
      const key = event.key.toLowerCase();
      const { undoDiagram, redoDiagram } = useNoteStore.getState();
      if (key === "z" && !event.shiftKey) undoDiagram();
      else if (key === "z" || (key === "y" && event.ctrlKey)) redoDiagram();
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openInput = () => setInputOpen(true);
  const closeInput = () => setInputOpen(false);

  // 把文件拖到页面任意位置：打开原文弹窗并导入，解析结果显示在弹窗里
  function importDroppedFile(file: File) {
    openInput();
    void importFile(file);
  }

  const mobileTabLabel = (id: TabId) => id === "export" ? t.editor.saveExport : t.editor.tabs[id];

  function onSubmitted() {
    closeInput();
    setPanelOpen(false);
    // 窄屏上画布可能已滚出视野：滚回画布，让用户看到生成进度
    pageRef.current?.closest(".workspace")?.scrollIntoView({ block: "nearest" });
  }

  return (
    <main
      ref={mainRef}
      className={`app-main${panelOpen ? " mobile-panel-open" : ""}`}
      onClick={(event) => {
        if (inputOpen || !(event.target instanceof Element) || event.target.closest(".sticker, .sticker-selection, [data-export-ignore='true']")) return;
        const target = event.target.closest<HTMLElement>("[data-content-id]");
        if (!target?.dataset.contentId || !pageRef.current?.contains(target)) return;
        selectContent(target.dataset.contentId, true, true);
        openTab("content");
      }}
      onDragEnter={(event) => {
        // 弹窗打开时由弹窗自己接收文件
        if (inputOpen || !isFileDrag(event)) return;
        event.preventDefault();
        setPageDrop(true);
      }}
    >
      {/* 宽屏上“撰写”位于顶栏菜单左侧，窄屏上固定在屏幕底部 */}
      {headerActions ? createPortal(<InputTrigger onOpen={openInput} />, headerActions) : null}
      {hasNote ? <Workspace pageRef={pageRef} fit={fit} onFitChange={setFit} onEditInput={openInput} onToast={onToast} /> : <section className="workspace" />}
      <aside id="editor-tools" className="panel side-panel" data-tab={tab} aria-label={t.editor.panelLabel}>
        <div className="mobile-panel-heading">
          <strong>{mobileTabLabel(tab)}</strong>
          <button type="button" className="icon-btn" aria-label={t.input.close} onClick={() => setPanelOpen(false)}>×</button>
        </div>
        <div className="desktop-creation-guide"><CreationGuide fit={fit} onCompose={openInput} onExport={() => {
          openTab("export");
          requestAnimationFrame(() => document.getElementById(window.matchMedia("(max-width: 900px)").matches ? "mobile-tab-export" : "tab-export")?.focus());
        }} /></div>
        <DraftBar />
        <LibraryBar />
        <div className="tabs" role="tablist">
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`tabpanel-${id}`}
              className={`tab${tab === id ? " is-active" : ""}`}
              onClick={() => setTab(id)}
            >
              {t.editor.tabs[id]}
            </button>
          ))}
        </div>
        <div ref={panelRef} role="tabpanel" id={`tabpanel-${tab}`} aria-label={t.editor.tabs[tab]}>
          {tab === "style" ? <StylePanel doodleEnabled={config.doodleEnabled} onRequestAiDoodle={() => void requestMainDoodle()} /> : null}
          {tab === "stickers" ? (
            <DeferredBoundary>
              <Suspense fallback={<p className="hint" role="status">{t.gallery.loading}</p>}>
                <StickerPanel doodleEnabled={config.doodleEnabled} />
              </Suspense>
            </DeferredBoundary>
          ) : null}
          {tab === "content" ? (
            <DeferredBoundary>
              <Suspense fallback={<p className="hint" role="status">{t.gallery.loading}</p>}>
                <ContentEditor key={noteSerial} selectedId={selectedId} onSelect={selectContent} onReady={onContentReady} />
              </Suspense>
            </DeferredBoundary>
          ) : null}
          {tab === "export" ? <ExportPanel pageRef={pageRef} fit={fit} /> : null}
        </div>
      </aside>
      <div className="mobile-creation-guide"><CreationGuide fit={fit} onCompose={openInput} onExport={() => {
          openTab("export");
          requestAnimationFrame(() => document.getElementById(window.matchMedia("(max-width: 900px)").matches ? "mobile-tab-export" : "tab-export")?.focus());
        }} /></div>
      <div className="mobile-editor-toolbar" role="group" aria-label={t.editor.panelLabel}>
        <button id="mobile-compose" type="button" aria-haspopup="dialog" onClick={openInput}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16-1 5 5-1L20 8l-4-4Z M13 7l4 4" /></svg>
          <span>{t.input.open}</span>
        </button>
        {TABS.map(id => (
          <button key={id} id={`mobile-tab-${id}`} type="button" aria-controls="editor-tools" aria-expanded={panelOpen && tab === id}
            className={panelOpen && tab === id ? "is-active" : ""}
            onClick={() => panelOpen && tab === id ? setPanelOpen(false) : openTab(id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {id === "style" ? <path d="M4 7h16M4 17h16M8 4v6m8 4v6" /> : id === "stickers" ? <path d="M20 14V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9l6-7Zm-6 7v-5a2 2 0 0 1 2-2h4M8 8h.01M14 8h.01M8 12q3 3 6 0" /> : id === "content" ? <path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5" /> : <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />}
            </svg>
            <span>{mobileTabLabel(id)}</span>
          </button>
        ))}
      </div>
      <Sheet open={inputOpen} onClose={closeInput} labelledBy="input-title" className="input-sheet">
        <InputPanel
          maxChars={config.maxInputChars}
          importState={importState}
          onImportFile={(file) => void importFile(file)}
          onClose={closeInput}
          onSubmitted={onSubmitted}
        />
      </Sheet>
      {pageDrop ? <FileDropOverlay className="is-page" onFile={importDroppedFile} onLeave={() => setPageDrop(false)} /> : null}
    </main>
  );
}
