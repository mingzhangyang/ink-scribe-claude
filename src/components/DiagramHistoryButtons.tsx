import { useT } from "../i18n/index.ts";
import { useNoteStore } from "../state/store.ts";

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
