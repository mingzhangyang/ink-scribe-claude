import { useEffect, useState } from "react";
import type { NoteCue, NoteSection, NoteStructure } from "../../shared/note.ts";
import { NOTE_LIMITS } from "../../shared/note.ts";
import { allowsPresentation, composeSection, LAYOUT_PRESENTATIONS, validTitleAccent } from "../../shared/editorial-composition.ts";
import { insertEditorialSection } from "../../shared/editorial-edit.ts";
import { NativeEditorialEditor, UpgradeEditorial } from "./editorial/NativeEditorialEditor.tsx";
import { EditorialModuleEditor, EditorialTitleAccent } from "./editorial/EditorialModuleEditor.tsx";
import { DIAGRAM_LIMITS, DIAGRAM_TEMPLATES, type DiagramBlock, type DiagramTemplate } from "../../shared/diagram.ts";
import { canDuplicateSection, duplicateSection, insertDiagram, removeSection, reorderSection } from "../diagrams/editor.ts";
import { DiagramSectionEditor, TemplateGlyph } from "./DiagramSectionEditor.tsx";
import { DiagramHistoryButtons } from "./DiagramHistoryButtons.tsx";
import { useT } from "../i18n/index.ts";
import { useNoteStore } from "../state/store.ts";

function splitHighlights(value: string): string[] {
  return value
    .split(/[;；,，、\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, NOTE_LIMITS.maxHighlights);
}

/** Quick insert is intentionally at the TOP of Content, not buried after every cue. */
function DiagramQuickInsert() {
  const note = useNoteStore((s) => s.note);
  const updateDiagram = useNoteStore((s) => s.updateDiagram);
  const t = useT().content.diagrams;
  const [expanded, setExpanded] = useState(false);
  const [selectedSection, setSelectedSection] = useState(0);
  const [lastAdded, setLastAdded] = useState<{ block: DiagramBlock; index: number } | null>(null);
  if (!note) return null;

  const section = Math.min(selectedSection, Math.max(0, note.sections.length - 1));
  const total = note.diagrams?.length ?? 0;
  const full = total >= DIAGRAM_LIMITS.maxBlocks;
  const inserted = lastAdded && note.diagrams?.[lastAdded.index] === lastAdded.block ? lastAdded : null;
  const add = (template: DiagramTemplate) => {
    const nextIndex = useNoteStore.getState().note?.diagrams?.length ?? 0;
    updateDiagram((current) => insertDiagram(current, section, template));
    const saved = useNoteStore.getState().note?.diagrams;
    if (saved?.length === nextIndex + 1) {
      setLastAdded({ block: saved[nextIndex], index: nextIndex });
      setExpanded(false);
    }
  };

  const openEditor = (diagram: DiagramBlock, index: number) => {
    const node = document.querySelector<HTMLElement>(
      '.diagram-section-controls[data-diagram-section="' + diagram.afterSection
      + '"] .diagram-editor-card[data-diagram-index="' + index + '"] .diagram-expand',
    );
    node?.scrollIntoView({ block: "center", behavior: "smooth" });
    if (node?.getAttribute("aria-expanded") !== "true") node?.click();
    node?.focus({ preventScroll: true });
  };

  return <section className="diagram-quick-insert" id="diagram-quick-insert" aria-label={t.quickTitle}>
    <button type="button" className="btn btn-link diagram-quick-trigger"
      aria-expanded={expanded} aria-controls="diagram-quick-options"
      onClick={() => setExpanded((value) => !value)}>
      <span aria-hidden="true">{expanded ? "−" : "＋"}</span>
      {full ? t.quickManageButton : t.add.replace(/^[＋+]\s*/, "")}
      <span className="diagram-limit">({total}/{DIAGRAM_LIMITS.maxBlocks})</span>
    </button>
    {expanded ? <div className="diagram-quick-options" id="diagram-quick-options">
      {full ? <>
        <p className="hint">{t.limitReached}</p>
        {note.diagrams?.map((diagram, index) => <button key={index} type="button"
          className="btn btn-link diagram-quick-existing"
          onClick={() => openEditor(diagram, index)}>
          {diagram.template ? t.templateNames[diagram.template] : t.customTitle}
          · {t.quickSection(diagram.afterSection + 1, "")}
        </button>)}
      </> : <>
        <label className="field diagram-quick-location">
          <span>{t.quickLocation}</span>
          <select value={section} onChange={(event) => setSelectedSection(Number(event.target.value))}
            aria-label={t.quickLocation}>
            {note.sections.map((item, i) => <option key={i} value={i}>
              {t.quickSection(i + 1, item.heading || "")}
            </option>)}
          </select>
        </label>
        <div className="diagram-template-picker diagram-quick-templates" role="group" aria-label={t.chooseTemplate}>
          {DIAGRAM_TEMPLATES.map((template) => <button
            type="button" key={template} className="diagram-template-choice"
            aria-label={t.insertTemplate(t.templateNames[template])}
            onClick={() => add(template)}>
            <TemplateGlyph template={template} />
            <span>{t.templateNames[template]}</span>
          </button>)}
        </div>
      </>}
    </div> : null}
    {inserted && !expanded ? <p className="hint is-ok diagram-quick-added" role="status">
      {t.quickAdded} <button type="button" className="btn btn-link"
        onClick={() => openEditor(inserted.block, inserted.index)}>{t.quickEdit}</button>
    </p> : null}
  </section>;
}

/** 结构化编辑：直接修改画布使用的 NoteStructure，便于修正 AI 的遗漏或措辞。 */
export function ContentEditor({ selectedId, onSelect, onReady }: { selectedId?: string; onSelect: (id?: string, jump?: boolean, focus?: boolean) => void; onReady: () => void }) {
  const note = useNoteStore((s) => s.note);
  const layout = useNoteStore((s) => s.settings.layout);
  const editorial = layout === "editorial";
  const noteSerial = useNoteStore((s) => s.noteSerial);
  const historyNavigation = useNoteStore((s) => s.historyNavigation);
  const updateNote = useNoteStore((s) => s.updateNote);
  const t = useT();
  const endTransaction = useNoteStore((s) => s.endDiagramTransaction);
  useEffect(onReady, [onReady]);
  // A field session ends when its inspector is hidden or the document changes.
  useEffect(() => () => endTransaction(), [noteSerial, endTransaction]);
  // Tie destructive confirmation to the section object AND diagram revision.
  // Reordering, replacing a section, or changing diagrams invalidates the prompt.
  const [pendingSectionRemoval, setPendingSectionRemoval] = useState<{
    section: NoteSection; diagrams: NoteStructure["diagrams"];
  } | null>(null);
  useEffect(() => setPendingSectionRemoval(null), [historyNavigation, noteSerial]);
  if (!note) return null;
  if (note.editorialDocument) return <NativeEditorialEditor key={noteSerial} note={note}
    selectedId={selectedId?.startsWith("native:") ? selectedId.slice(7) : undefined} onSelect={(id) => onSelect("native:" + id)} />;

  const patch = (p: Partial<NoteStructure>, transactionKey?: string) => updateNote((n) => {
    if (n !== note) return n;
    const next = { ...n, ...p };
    if (!validTitleAccent(next.title, next.titleAccent)) delete next.titleAccent;
    return next;
  }, transactionKey);
  const patchCue = (i: number, p: Partial<NoteCue>, field: "keyword" | "note") =>
    patch({ cues: note.cues.map((c, j) => (j === i ? { ...c, ...p } : c)) }, `cue:${i}:${field}`);
  const patchSection = (i: number, p: Partial<NoteSection>, field: "heading" | "body" | "highlights") =>
    patch({ sections: note.sections.map((s, j) => {
      if (j !== i) return s;
      const next = { ...s, ...p };
      // The user owns the words. Never keep a source-checked visual claim
      // attached to edited text, or discard edits to satisfy a layout.
      if (p.content !== undefined || p.highlights !== undefined) {
        delete next.presentation;
        delete next.cardColumns;
      }
      return next;
    }) }, `section:${i}:${field}`);
  // Legacy slots are positional. Clear a selection after changing their order.
  const structuralEdit = (edit: () => void) => { edit(); onSelect(undefined, false); };
  const moveSection = (i: number, delta: number) => structuralEdit(() => updateNote((current) => current === note ? reorderSection(current, i, delta) : current));
  const commitModule = (i: number, original: NoteSection, next: NoteSection) => updateNote((current) =>
    current.sections[i] !== original || original === next ? current : {
      ...current, sections: current.sections.map((section, j) => j === i ? next : section),
    });

  return (
    <div className="panel-body content-editor" onFocusCapture={(event) => {
      const field = event.target.closest<HTMLElement>("[data-content-field]");
      if (field?.dataset.contentField) onSelect(field.dataset.contentField, false);
    }}>
      <div className="button-row content-history"><DiagramHistoryButtons primary /></div>
      <label className="field content-locator">
        <span>{t.content.chooseContent}</span>
        <select aria-label={t.content.chooseContent} value={selectedId ?? ""} onChange={(e) => onSelect(e.target.value || undefined, true, false)}>
          <option value="">{t.content.chooseContentHint}</option>
          <option value="title">{t.content.title}</option>
          <option value="date">{t.content.date}</option>
          <option value="cues">{t.content.cues(note.cues.length, NOTE_LIMITS.maxCues)}</option>
          {note.cues.map((cue, i) => <option key={`cue:${i}`} value={`cue:${i}`}>{t.content.cueKeywordLabel(i + 1)} · {cue.keyword.slice(0, 24)}</option>)}
          {note.sections.flatMap((section, i) => [
            <option key={`heading:${i}`} value={`heading:${i}`}>{t.content.headingLabel(i + 1)} · {section.heading?.slice(0, 24)}</option>,
            <option key={`section:${i}`} value={`section:${i}`}>{t.content.bodyLabel(i + 1)} · {(section.heading || section.content).slice(0, 24)}</option>,
          ])}
          <option value="summary">{t.content.summary}</option>
        </select>
        <small className="hint">{t.content.clickToEdit}</small>
      </label>
      {editorial ? <UpgradeEditorial note={note} /> : null}
      <DiagramQuickInsert />
      <label className="field" data-content-field="title">
        <span>{t.content.title}</span>
        <input type="text" value={note.title} maxLength={NOTE_LIMITS.title} onChange={(e) => patch({ title: e.target.value }, "title")} onBlur={endTransaction} />
      </label>
      {editorial || note.titleAccent ? <EditorialTitleAccent key={JSON.stringify([noteSerial, note.title, note.titleAccent])} title={note.title}
        accent={note.titleAccent} onCommit={(titleAccent) => patch({ titleAccent })} /> : null}
      <label className="field" data-content-field="date">
        <span>{t.content.date}</span>
        <input type="text" value={note.date ?? ""} maxLength={NOTE_LIMITS.date} onChange={(e) => patch({ date: e.target.value || undefined }, "date")} onBlur={endTransaction} />
      </label>

      <fieldset className="field" data-content-field="cues">
        <legend>{t.content.cues(note.cues.length, NOTE_LIMITS.maxCues)}</legend>
        {note.cues.map((cue, i) => (
          <div key={i} className="editor-row" data-content-field={`cue:${i}`}>
            <input
              type="text"
              value={cue.keyword}
              maxLength={NOTE_LIMITS.cueKeyword}
              placeholder={t.content.cueKeyword}
              aria-label={t.content.cueKeywordLabel(i + 1)}
              onChange={(e) => patchCue(i, { keyword: e.target.value }, "keyword")} onBlur={endTransaction}
            />
            <input
              type="text"
              value={cue.note}
              maxLength={NOTE_LIMITS.cueNote}
              placeholder={t.content.cueNote}
              aria-label={t.content.cueNoteLabel(i + 1)}
              onChange={(e) => patchCue(i, { note: e.target.value }, "note")} onBlur={endTransaction}
            />
            <button type="button" className="icon-btn" aria-label={t.content.removeCue(i + 1)} onClick={() => structuralEdit(() => patch({ cues: note.cues.filter((_, j) => j !== i) }))}>
              ×
            </button>
          </div>
        ))}
        {note.cues.length < NOTE_LIMITS.maxCues ? (
          <button type="button" className="btn btn-link" onClick={() => structuralEdit(() => patch({ cues: [...note.cues, { keyword: t.content.newCue, note: "" }] }))}>
            {t.content.addCue}
          </button>
        ) : null}
      </fieldset>

      <fieldset className="field">
        <legend>{editorial ? t.content.editorial.modules(note.sections.length, NOTE_LIMITS.maxSections) : t.content.sections(note.sections.length, NOTE_LIMITS.maxSections)}</legend>
        {editorial ? <p className="hint">{t.content.editorial.moduleHelp}</p> : null}
        {note.sections.map((section, i) => {
          const sharedModule = allowsPresentation(layout, section.presentation) && section.presentation !== "paragraph" && !!composeSection(section, section.presentation);
          const moduleEditor = editorial || sharedModule;
          const missing = section.highlights.filter((h) => !section.content.toLowerCase().includes(h.toLowerCase()));
          const attachedDiagramCount = note.diagrams?.filter((diagram) => diagram.afterSection === i).length ?? 0;
          const confirmDelete = (editorial || attachedDiagramCount > 0)
            && pendingSectionRemoval?.section === section
            && pendingSectionRemoval.diagrams === note.diagrams;
          const rawFields = <>
              {section.presentation && section.presentation !== "paragraph" ? <p className="hint">{moduleEditor ? t.content.editorialPresentationHint : t.content.modulePlainFallback}</p> : null}
              <textarea
                value={section.content}
                rows={4}
                maxLength={NOTE_LIMITS.content}
                aria-label={t.content.bodyLabel(i + 1)}
                data-content-field={!moduleEditor || !section.presentation || section.presentation === "paragraph" ? `section:${i}` : undefined}
                onChange={(e) => patchSection(i, { content: e.target.value }, "body")} onBlur={endTransaction}
              />
              <input
                type="text"
                value={section.highlightInput ?? section.highlights.join("；")}
                placeholder={t.content.highlights}
                aria-label={t.content.highlightsLabel(i + 1)}
                onChange={(e) => patchSection(i, { highlightInput: e.target.value, highlights: splitHighlights(e.target.value) }, "highlights")} onBlur={endTransaction}
              />
              {missing.length > 0 ? <p className="hint is-warn">{t.content.missing(missing)}</p> : null}
          </>;
          return (
            <div key={i} className="section-editor" data-content-field={`section:${i}`}>
              <div className="editor-row">
                <input
                  type="text"
                  value={section.heading ?? ""}
                  maxLength={NOTE_LIMITS.heading}
                  placeholder={t.content.heading}
                  aria-label={t.content.headingLabel(i + 1)}
                  data-content-field={`heading:${i}`}
                  onChange={(e) => patchSection(i, { heading: e.target.value || undefined }, "heading")} onBlur={endTransaction}
                />
                <button type="button" className="icon-btn" aria-label={t.content.moveUp} disabled={i === 0} onClick={() => moveSection(i, -1)}>
                  ↑
                </button>
                <button type="button" className="icon-btn" aria-label={t.content.moveDown} disabled={i === note.sections.length - 1} onClick={() => moveSection(i, 1)}>
                  ↓
                </button>
                <button type="button" className="icon-btn" aria-label={t.content.copySection(i + 1)}
                  title={canDuplicateSection(note, i) ? t.content.copySection(i + 1) : t.content.copySectionLimit}
                  disabled={!canDuplicateSection(note, i)}
                  onClick={() => {
                    updateNote(current => current.sections[i] === section ? duplicateSection(current, i) : current);
                    if (useNoteStore.getState().note !== note) onSelect(`section:${i + 1}`);
                  }}>
                  ⧉
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t.content.removeSection(i + 1)}
                  disabled={note.sections.length <= 1}
                  onClick={() => {
                    if (editorial || attachedDiagramCount > 0) {
                      setPendingSectionRemoval({ section, diagrams: note.diagrams });
                      return;
                    }
                    structuralEdit(() => updateNote((current) => current.sections[i] === section ? removeSection(current, i) : current));
                    setPendingSectionRemoval(null);
                  }}
                >
                  ×
                </button>
              </div>
              {confirmDelete ? <div className="section-remove-confirmation" role="group"
                aria-label={t.content.removeSection(i + 1)}>
                <p className="hint is-warn" role="alert">{attachedDiagramCount > 0 ? t.content.sectionRemovesDiagrams(attachedDiagramCount) : t.content.editorial.removeWarning}</p>
                <button type="button" className="btn btn-link"
                  onClick={() => {
                    structuralEdit(() => updateNote((current) => current.sections[i] === section && current.diagrams === note.diagrams
                      ? removeSection(current, i) : current));
                    setPendingSectionRemoval(null);
                  }}>{attachedDiagramCount > 0 ? t.content.confirmRemoveSectionWithDiagrams(i + 1) : t.content.editorial.confirmRemove(i + 1)}</button>
                <button type="button" className="btn btn-link"
                  onClick={() => setPendingSectionRemoval(null)}>{t.content.cancelRemoveSection}</button>
              </div> : null}
              <EditorialModuleEditor key={noteSerial + ":" + layout + ":" + i} section={section} index={i} allowedRoles={LAYOUT_PRESENTATIONS[layout]} enabled={moduleEditor}
                onCommit={(next) => commitModule(i, section, next)}>{rawFields}</EditorialModuleEditor>
              {editorial && note.sections.length < NOTE_LIMITS.maxSections ? <button type="button" className="btn btn-link"
                aria-label={t.content.editorial.insertAfterLabel(i + 1)}
                onClick={() => structuralEdit(() => updateNote((current) => current.sections[i] === section ? insertEditorialSection(current, i + 1) : current))}>
                {t.content.editorial.insertAfter}
              </button> : null}
              <DiagramSectionEditor sectionIndex={i} />
            </div>
          );
        })}
        {note.sections.length < NOTE_LIMITS.maxSections ? (
          <button
            type="button"
            className="btn btn-link"
            onClick={() => structuralEdit(() => editorial ? updateNote((current) => insertEditorialSection(current, current.sections.length))
              : patch({ sections: [...note.sections, { heading: t.content.newSectionHeading, content: t.content.newSectionContent, highlights: [] }] }))}
          >
            {editorial ? t.content.editorial.addModule : t.content.addSection}
          </button>
        ) : null}
      </fieldset>

      <label className="field" data-content-field="summary">
        <span>{t.content.summary}</span>
        <textarea value={note.summary} rows={3} maxLength={NOTE_LIMITS.summary} onChange={(e) => patch({ summary: e.target.value }, "summary")} onBlur={endTransaction} />
      </label>
    </div>
  );
}
