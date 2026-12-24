import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { noteLanguage } from "../../shared/note.ts";
import { templateLabel } from "../../shared/options.ts";
import { ApiRequestError, fetchPublishedNote, type ViewableNote } from "../api.ts";
import { confirmAction } from "../components/ConfirmDialog.tsx";
import { NotePage } from "../components/note/NotePage.tsx";
import { NoteFitNotice, NoteFitStatus } from "../components/note/NoteFitStatus.tsx";
import type { NoteFitState } from "../components/note/useNoteFit.ts";
import { PAGE_WIDTH } from "../config/appearance.ts";
import { resolveCanvasAppearance } from "../../shared/editorial-theme.ts";
import { fileNameFor, renderNoteBlob } from "../export/exportImage.ts";
import { matchesSnapshot, saveImage, type PreparedImage, type Snapshot } from "../export/shareImage.ts";
import { errorMessage, useT } from "../i18n/index.ts";
import { checkLibraryLink, hasUnsavedWork } from "../library/controller.ts";
import { linkProps, navigate, parseRoute } from "../router.ts";
import { useNoteStore, type RequestError } from "../state/store.ts";

const noop = () => {};

type State = { kind: "loading" } | { kind: "error"; code: string; message?: string } | { kind: "ready"; data: ViewableNote };

/** 已发布笔记的只读查看页：可复制链接、下载图片，或载入编辑器继续修改。 */
export function NoteViewPage({ id, onToast }: { id: string; onToast: (message: string) => void }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const pageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const openingRef = useRef(false);
  const prepared = useRef<PreparedImage | null>(null);
  const [width, setWidth] = useState(PAGE_WIDTH);
  const [pageHeight, setPageHeight] = useState(1188);
  const [exporting, setExporting] = useState(false);
  const [fit, setFit] = useState<NoteFitState | null>(null);
  const loadShared = useNoteStore((s) => s.loadShared);
  const t = useT();

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    fetchPublishedNote(id)
      .then((data) => !cancelled && setState({ kind: "ready", data }))
      .catch((error: unknown) => {
        if (cancelled) return;
        // 文案在渲染时按当前界面语言生成，切换语言后提示也随之切换
        setState(error instanceof ApiRequestError ? { kind: "error", ...error.detail } : { kind: "error", code: "INTERNAL_ERROR" });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (state.kind === "ready") {
      document.title = t.view.documentTitle(state.data.note.title);
    } else if (state.kind === "error") {
      document.title = `${state.code === "NOT_FOUND" ? t.view.notFound : t.view.loadFailed} · ${t.app.name}`;
    }
  }, [state, t]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(() => {
      setWidth(frame.clientWidth);
      if (pageRef.current) setPageHeight(pageRef.current.offsetHeight);
    });
    observer.observe(frame);
    if (pageRef.current) observer.observe(pageRef.current);
    return () => observer.disconnect();
  }, [state.kind]);

  if (state.kind === "loading") {
    return (
      <main className="page-center">
        <p className="hint">{t.view.loading}</p>
      </main>
    );
  }
  if (state.kind === "error") {
    return (
      <main className="page-center">
        <div className="empty-state">
          <h2>
            {state.code === "NOT_FOUND"
              ? t.view.notFound
              : state.message
                ? errorMessage(t, { code: state.code as RequestError["code"], message: state.message })
                : t.view.loadFailed}
          </h2>
          <div className="button-row">
            <a className="btn btn-secondary" {...linkProps("/")}>{t.app.backToEditor}</a>
            <a className="btn btn-secondary" {...linkProps("/gallery")}>{t.view.toGallery}</a>
          </div>
        </div>
      </main>
    );
  }

  const { data } = state;
  const locale = noteLanguage(data.note);
  const template = templateLabel(data.summary.template, locale) ?? (locale === "en" ? "Note" : "笔记");
  const page = (
    <NotePage
      ref={pageRef}
      note={data.note}
      settings={data.settings}
      stickers={data.stickers}
      aiDoodle={data.doodle}
      selectedStickerId={null}
      interactive={false}
      displayScale={1}
      onSelectSticker={noop}
      onChangeSticker={noop}
      onRemoveSticker={noop}
      onFitChange={setFit}
    />
  );
  const scale = Math.min(1, width / PAGE_WIDTH);

  async function download() {
    if (!pageRef.current || fit?.status !== "ready") return;
    const snapshot: Snapshot = [data, t];
    const cached = prepared.current && matchesSnapshot(prepared.current.snapshot, snapshot) ? prepared.current : null;
    prepared.current = cached;
    setExporting(true);
    try {
      let image = cached;
      // 已有对应当前笔记的图片时不能有任何 await：分享面板必须在本次点击事件中打开
      if (!image) {
        const { blob, scale: used } = await renderNoteBlob(pageRef.current, {
          format: "png",
          scale: 2,
          ...resolveCanvasAppearance(data.settings),
        });
        image = { snapshot, file: new File([blob], fileNameFor(data.note.title, "png"), { type: blob.type }), scale: used };
      }
      const result = await saveImage(image.file, cached !== null);
      // 分享面板没有完成时保留图片，再点一次可立即打开
      prepared.current = result === "needs-tap" || result === "cancelled" ? image : null;
      if (result === "needs-tap") onToast(t.view.tapAgain);
    } catch {
      onToast(t.view.exportFailed);
    } finally {
      setExporting(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href.split("?")[0]);
      onToast(t.view.linkCopied);
    } catch {
      onToast(t.view.linkFailed);
    }
  }

  async function openInEditor() {
    if (openingRef.current) return;
    openingRef.current = true;
    const before = useNoteStore.getState();
    // An in-flight library check or confirmation must never replace a document edited/opened meanwhile.
    const stillCurrent = () => {
      const route = parseRoute(location.pathname);
      const now = useNoteStore.getState();
      return route.name === "note" && route.id === id && now.documentSerial === before.documentSerial
        && now.libraryLink === before.libraryLink && now.input === before.input
        && now.note === before.note && now.settings === before.settings
        && now.stickers === before.stickers && now.aiDoodle === before.aiDoodle;
    };
    try {
      // The editor is unmounted here: a linked note may have been changed or deleted in another tab.
      if (before.libraryLink) await checkLibraryLink(true);
      if (!stillCurrent()) return;
      if (hasUnsavedWork() && !(await confirmAction(t.library.replaceConfirm, t.library.replaceAction, { danger: true }))) return;
      if (!stillCurrent()) return;
      loadShared(data);
      navigate("/");
    } finally {
      openingRef.current = false;
    }
  }

  return (
    <main className="view-main">
      <header className="view-header">
        <div className="view-topbar">
          {data.summary.visibility === "public" ? (
            <a className="view-gallery-link" {...linkProps("/gallery")}>
              <span aria-hidden="true">←</span>
              {t.view.browseGallery}
            </a>
          ) : null}
          <div className="button-row view-actions">
            <button type="button" className="btn btn-small btn-secondary" onClick={() => void copyLink()}>
              {t.view.copyLink}
            </button>
            <button type="button" className="btn btn-small btn-secondary" disabled={exporting || fit?.status !== "ready"} onClick={() => void download()}>
              {exporting ? t.view.exporting : t.view.download}
            </button>
            <button type="button" className="btn btn-small btn-primary" onClick={() => void openInEditor()}>
              {t.view.openInEditor}
            </button>
          </div>
        </div>
        <div className="view-meta">
          <h2>{data.note.title}</h2>
          <p className="hint">
            {template}
            {data.note.date ? ` · ${data.note.date}` : ""}
            {data.summary.visibility === "unlisted" ? t.view.unlisted : ""}
          </p>
        </div>
      </header>
      <NoteFitStatus fit={fit} />
      <NoteFitNotice fit={fit} fixed />
      <div className="view-frame" ref={frameRef}>
        <div className="page-frame" style={{ width: PAGE_WIDTH * scale, height: pageHeight * scale }}>
          <div className="page-scaler" style={{ transform: `scale(${scale})` }}>
            {page}
          </div>
        </div>
      </div>
    </main>
  );
}
