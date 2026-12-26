import { useT } from "../i18n/index.ts";
import { useNoteStore } from "../state/store.ts";

/** 画布上的撤销与重做：内容、示意图、贴纸和重新生成共用一份历史，任何面板下都能用。 */
export function CanvasHistoryButtons() {
  const t = useT();
  const canUndo = useNoteStore((s) => s.diagramUndo.length > 0);
  const canRedo = useNoteStore((s) => s.diagramRedo.length > 0);
  const undo = useNoteStore((s) => s.undoDiagram);
  const redo = useNoteStore((s) => s.redoDiagram);
  return (
    <div className="history-controls" role="group" aria-label={t.workspace.history}>
      <button type="button" className="icon-btn" disabled={!canUndo} onClick={undo} title={t.workspace.undoTitle}
        aria-label={t.content.diagrams.undo} aria-keyshortcuts="Control+Z Meta+Z">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
      </button>
      <button type="button" className="icon-btn" disabled={!canRedo} onClick={redo} title={t.workspace.redoTitle}
        aria-label={t.content.diagrams.redo} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" /></svg>
      </button>
    </div>
  );
}

/** One content history toolbar, also used by the existing diagram inspectors. */
export function DiagramHistoryButtons({ primary = false, onNavigate }: { primary?: boolean; onNavigate?: () => void } = {}) {
  const t = useT().content.diagrams;
  const undoCount = useNoteStore((s) => s.diagramUndo.length);
  const redoCount = useNoteStore((s) => s.diagramRedo.length);
  const undoDiagram = useNoteStore((s) => s.undoDiagram);
  const redoDiagram = useNoteStore((s) => s.redoDiagram);
  const className = primary ? "btn btn-secondary" : "btn btn-link";
  return <>
    <button type="button" className={className} disabled={undoCount === 0}
      onClick={() => { undoDiagram(); onNavigate?.(); }}>{t.undo}</button>
    <button type="button" className={className} disabled={redoCount === 0}
      onClick={() => { redoDiagram(); onNavigate?.(); }}>{t.redo}</button>
  </>;
}
