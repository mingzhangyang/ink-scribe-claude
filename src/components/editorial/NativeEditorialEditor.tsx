import { useId, useState } from "react";
import { editorialFromNote, isEditorialDocument, type EditorialDocument } from "../../../shared/editorial.ts";
import { nativeEditorialNote, moveEditorialBlock } from "../../../shared/native-editorial.ts";
import type { NoteStructure } from "../../../shared/note.ts";
import { validateEditorialPublishRequest } from "../../../shared/publishing.ts";
import { useNoteStore } from "../../state/store.ts";
import { useNumberLineDrafts, hasUnappliedNumberLines } from "../../diagrams/numberLineDrafts.ts";
import { downloadBlob } from "../../export/exportImage.ts";
import { resolveDoodle } from "../note/NotePage.tsx";
import { useT } from "../../i18n/index.ts";
import { confirmAction } from "../ConfirmDialog.tsx";

export function UpgradeEditorial({ note }: { note: NoteStructure }) {
  const t = useT().content.nativeEditorial;
  const [error, setError] = useState(false);
  async function upgrade() {
    const before = useNoteStore.getState();
    if (before.note !== note || before.settings.layout !== "editorial"
      || hasUnappliedNumberLines(before.note, before.noteSerial, useNumberLineDrafts.getState().drafts)) {
      setError(true); return;
    }
    const document = editorialFromNote(note);
    if (!isEditorialDocument(document)) { setError(true); return; }
    if (!await confirmAction(t.upgradeConfirm, t.upgrade, { danger: true })) return;
    const now = useNoteStore.getState();
    if (now.note !== note || now.settings.layout !== "editorial"
      || hasUnappliedNumberLines(now.note, now.noteSerial, useNumberLineDrafts.getState().drafts)) return;
    now.updateNote((current) => current === note ? nativeEditorialNote(document, note) : current);
  }
  return <div className="native-editorial-controls">
    <p className="hint">{t.upgradeHint}</p>
    <button type="button" className="btn btn-secondary" onClick={() => void upgrade()}>{t.upgrade}</button>
    {error ? <p className="hint is-warn" role="alert">{t.upgradeError}</p> : null}
  </div>;
}

export function NativeEditorialEditor({ note }: { note: NoteStructure }) {
  const t = useT().content.nativeEditorial;
  const document = note.editorialDocument!;
  const jsonLabelId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const settings = useNoteStore((s) => s.settings);
  const commit = (next: EditorialDocument) => useNoteStore.getState().updateNote((current) =>
    current === note && isEditorialDocument(next) ? nativeEditorialNote(next, current) : current);
  function apply() {
    try {
      const next: unknown = JSON.parse(draft ?? "");
      if (!isEditorialDocument(next)) throw Error("invalid");
      commit(next); setDraft(null); setMessage("");
    } catch { setMessage(t.invalid); }
  }
  function exportRequest() {
    const current = useNoteStore.getState();
    if (current.note !== note) return;
    const appearance = current.settings;
    // Freeze the actual rendered decoration, including the built-in theme or
    // generated drawing. Native API snapshots never depend on transient AI mode.
    const doodleSpec = resolveDoodle(note, current.settings, current.aiDoodle);
    const request = {
      schemaVersion: 2, document, template: current.input.template,
      appearance: { ...appearance, layout: "editorial", doodleMode: doodleSpec ? "auto" : "none" },
      stickers: current.stickers, ...(doodleSpec ? { doodleSpec } : {}), visibility: "unlisted",
    };
    const valid = validateEditorialPublishRequest(request);
    if (!valid.ok) { setMessage(t.invalidRequest + " " + valid.issues.map((issue) => issue.path + ": " + issue.code).join("; ")); return; }
    downloadBlob(new Blob([JSON.stringify(valid.value, null, 2)], { type: "application/json" }), "editorial-publication.json");
    setMessage("");
  }
  return <div className="panel-body content-editor native-editorial-controls">
    <h3>{t.heading}</h3>
    <p className="hint">{t.description}</p>
    {document.blocks.map((block, i) => <div className="editor-row" key={block.id}>
      <span className="native-block-label">{i + 1}. {block.type} · {block.id}</span>
      <button type="button" className="icon-btn" disabled={draft !== null || i <= 1} aria-label={t.moveUp(i + 1)}
        onClick={() => commit(moveEditorialBlock(document, block.id, -1))}>↑</button>
      <button type="button" className="icon-btn" disabled={draft !== null || i === 0 || i === document.blocks.length - 1} aria-label={t.moveDown(i + 1)}
        onClick={() => commit(moveEditorialBlock(document, block.id, 1))}>↓</button>
    </div>)}
    {draft === null ? <button type="button" className="btn btn-secondary" onClick={() => { setDraft(JSON.stringify(document, null, 2)); setMessage(""); }}>{t.editJson}</button> :
      <div className="field">
        <label className="field"><span id={jsonLabelId}>{t.jsonLabel}</span><textarea aria-labelledby={jsonLabelId} rows={16} spellCheck={false} className="native-json" value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
        <p className="hint">{t.jsonHint}</p>
        <div className="button-row"><button type="button" className="btn btn-primary" onClick={apply}>{t.apply}</button>
          <button type="button" className="btn btn-secondary" onClick={() => { setDraft(null); setMessage(""); }}>{t.cancel}</button></div>
      </div>}
    <button type="button" className="btn btn-secondary" disabled={draft !== null} onClick={exportRequest}>{t.exportRequest}</button>
    <p className="hint">{t.exportHint}</p>
    {settings.layout !== "editorial" ? <p className="hint is-warn">{t.layoutLocked}</p> : null}
    {message ? <p className="hint is-warn" role="alert">{message}</p> : null}
  </div>;
}
