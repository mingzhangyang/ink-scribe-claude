import { captureCreationOutcome } from "../analytics/creation.ts";
import { useRef, useState, type RefObject } from "react";
import { resolveCanvasAppearance } from "../../shared/editorial-theme.ts";
import {
  clipboardSupport,
  copyToClipboard,
  effectiveScale,
  fileNameFor,
  renderNoteBlob,
  type ExportFormat,
  type ExportScale,
} from "../export/exportImage.ts";
import { matchesSnapshot, saveImage, type PreparedImage, type Snapshot } from "../export/shareImage.ts";
import { useT } from "../i18n/index.ts";
import { useNoteStore } from "../state/store.ts";
import { hasUnappliedNumberLines, useNumberLineDrafts } from "../diagrams/numberLineDrafts.ts";
import type { NoteFitState } from "./note/useNoteFit.ts";

// 只保存状态与参数，文案在渲染时按当前界面语言生成
type Task = "download" | "copy";
type Status =
  | { kind: "idle" }
  | { kind: "working"; task: Task }
  // 图片已交给系统分享面板，等用户在面板中选择
  | { kind: "sharing" }
  // 图片已备好，但点击手势已过期：需要再点一次才能打开分享面板
  | { kind: "ready"; snapshot: Snapshot }
  | { kind: "done"; task: Task | "share"; reducedScale?: number }
  | { kind: "error"; task: Task };

export function ExportPanel({ pageRef, fit }: { pageRef: RefObject<HTMLDivElement | null>; fit: NoteFitState | null }) {
  const note = useNoteStore((s) => s.note);
  const noteSerial = useNoteStore((s) => s.noteSerial);
  const drafts = useNumberLineDrafts((s) => s.drafts);
  const settings = useNoteStore((s) => s.settings);
  const stickers = useNoteStore((s) => s.stickers);
  const aiDoodle = useNoteStore((s) => s.aiDoodle);
  const selectSticker = useNoteStore((s) => s.selectSticker);
  const [format, setFormat] = useState<ExportFormat>("png");
  const [scale, setScale] = useState<ExportScale>(2);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const prepared = useRef<PreparedImage | null>(null);
  const t = useT();
  const clipboard = clipboardSupport();
  const page = pageRef.current;
  const width = page?.offsetWidth ?? 840;
  const height = page?.offsetHeight ?? 1188;
  const actualScale = effectiveScale(width, height, scale);

  if (!note) return null;
  const unapplied = hasUnappliedNumberLines(note, noteSerial, drafts);
  const snapshot: Snapshot = [note, settings, stickers, aiDoodle, t, format, scale];
  const busy = status.kind === "working" || status.kind === "sharing" || fit?.status !== "ready" || unapplied;
  const ensureApplied = () => {
    const current = useNoteStore.getState();
    if (hasUnappliedNumberLines(current.note, current.noteSerial, useNumberLineDrafts.getState().drafts)) {
      throw new Error("Unapplied diagram parameters must not be exported");
    }
  };

  async function render(fmt: ExportFormat) {
    const node = pageRef.current;
    if (!node) throw new Error("画布尚未就绪");
    ensureApplied();
    selectSticker(null);
    const result = await renderNoteBlob(node, {
      format: fmt,
      scale,
      ...resolveCanvasAppearance(settings),
    });
    ensureApplied();
    return result;
  }

  async function handleDownload() {
    if (busy) return;
    const outcome = captureCreationOutcome();
    const cached = prepared.current && matchesSnapshot(prepared.current.snapshot, snapshot) ? prepared.current : null;
    prepared.current = cached;
    try {
      let image = cached;
      // 已有对应当前内容的图片时不能有任何 await：分享面板必须在本次点击事件中打开
      if (!image) {
        setStatus({ kind: "working", task: "download" });
        const { blob, scale: used } = await render(format);
        image = { snapshot, file: new File([blob], fileNameFor(note!.title, format), { type: blob.type }), scale: used };
      }
      ensureApplied();
      setStatus({ kind: "sharing" });
      const result = await saveImage(image.file, cached !== null);
      // 分享面板没有完成时保留图片，再点一次可立即打开
      prepared.current = result === "needs-tap" || result === "cancelled" ? image : null;
      if (result === "cancelled") {
        outcome("share_cancelled");
        setStatus({ kind: "idle" });
      } else if (result === "needs-tap") {
        outcome("share_retry_required");
        setStatus({ kind: "ready", snapshot });
      } else {
        outcome(result === "shared" ? "share_completed" : "export_completed");
        setStatus({ kind: "done", task: result === "shared" ? "share" : "download", ...(image.scale < scale ? { reducedScale: image.scale } : {}) });
      }
    } catch {
      outcome("export_failed", "EXPORT_ERROR");
      setStatus({ kind: "error", task: "download" });
    }
  }

  function handleCopy() {
    if (!clipboard.supported || busy) return;
    const outcome = captureCreationOutcome();
    setStatus({ kind: "working", task: "copy" });
    const fail = () => { outcome("export_failed", "EXPORT_ERROR"); setStatus({ kind: "error", task: "copy" }); };
    // ClipboardItem 必须在点击事件中同步创建，图片内容以 Promise 形式提供
    const blob = render("png").then((r) => r.blob);
    try {
      copyToClipboard(blob)
        .then(() => { outcome("export_completed"); setStatus({ kind: "done", task: "copy" }); })
        .catch(fail);
    } catch {
      blob.catch(() => undefined);
      fail();
    }
  }

  return (
    <div className="panel-body">
      <fieldset className="field">
        <legend>{t.export.format}</legend>
        <div className="chip-group" role="radiogroup" aria-label={t.export.formatLabel}>
          {(["png", "jpeg"] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={format === f} className={`chip${format === f ? " is-active" : ""}`} onClick={() => setFormat(f)}>
              {f === "png" ? t.export.png : t.export.jpeg}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="field">
        <legend>{t.export.scale}</legend>
        <div className="chip-group" role="radiogroup" aria-label={t.export.scaleLabel}>
          {([1, 2, 3] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={scale === s} className={`chip${scale === s ? " is-active" : ""}`} onClick={() => setScale(s)}>
              {s}x
            </button>
          ))}
        </div>
        <p className="hint">
          {t.export.size(Math.round(width * actualScale), Math.round(height * actualScale))}
          {actualScale < scale ? t.export.sizeLimited : ""}
        </p>
      </fieldset>

      <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void handleDownload()}>
        {t.export.download}
      </button>
      <button
        type="button"
        className="btn btn-secondary btn-block"
        disabled={busy || !clipboard.supported}
        onClick={handleCopy}
        title={clipboard.supported ? t.export.copyTitle : clipboard.reason}
      >
        {t.export.copy}
      </button>
      {!clipboard.supported ? <p className="hint">{t.export.copyUnsupported(clipboard.reason)}</p> : null}
      {unapplied ? <p className="hint is-warn" role="status">{t.export.pendingDiagram}</p> : null}

      <div className="export-status" aria-live="polite">
        {status.kind === "working" ? <p className="hint">{status.task === "copy" ? t.export.copying : t.export.rendering}</p> : null}
        {status.kind === "ready" ? <p className="hint">{matchesSnapshot(status.snapshot, snapshot) ? t.export.tapAgain : t.export.changed}</p> : null}
        {status.kind === "done" ? (
          <p className="hint is-ok">
            {status.task === "copy"
              ? t.export.copied
              : status.reducedScale !== undefined
                ? (status.task === "share" ? t.export.sharedReduced : t.export.downloadedReduced)(status.reducedScale.toFixed(2))
                : status.task === "share" ? t.export.shared : t.export.downloaded}
          </p>
        ) : null}
        {status.kind === "error" ? <p className="hint is-error">{status.task === "copy" ? t.export.copyFailed : t.export.failed}</p> : null}
      </div>
      <p className="hint">{t.export.local}</p>
    </div>
  );
}
