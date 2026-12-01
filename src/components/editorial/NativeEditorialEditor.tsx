import { useEffect, useState } from "react";
import { editorialFromNote, isEditorialDocument, type EditorialDocument, type EditorialBlock, EDITORIAL_LIMITS } from "../../../shared/editorial.ts";
import { nativeEditorialNote, editorialBlockText, locateEditorialBlock, editEditorialSiblings, moveEditorialBlock, newEditorialBlock, copyEditorialBlock, editorialInsertTypes } from "../../../shared/native-editorial.ts";
import type { NoteStructure } from "../../../shared/note.ts";
import { validateEditorialPublishRequest } from "../../../shared/publishing.ts";
import { useNoteStore } from "../../state/store.ts";
import { useNumberLineDrafts, hasUnappliedNumberLines } from "../../diagrams/numberLineDrafts.ts";
import { downloadBlob } from "../../export/exportImage.ts";
import { resolveDoodle } from "../note/NotePage.tsx";
import { useT } from "../../i18n/index.ts";
import { usePreferences } from "../../state/preferences.ts";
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

const labels = {
  hero: ["标题", "Title"], "section-header": ["小标题", "Heading"], paragraph: ["正文", "Paragraph"],
  columns: ["双栏", "Two columns"], "card-grid": ["卡片", "Cards"], steps: ["步骤", "Steps"],
  metrics: ["指标", "Metrics"], comparison: ["对比", "Comparison"], callout: ["核心观点", "Key point"],
  quote: ["引用", "Quote"], diagram: ["图形", "Diagram"], divider: ["分隔线", "Divider"],
} as const;

// Preserve a surviving unique emphasis phrase. Other text-only edits use
// ordinary ink; unchanged titles retain every original run.
function titleRuns(block: Extract<EditorialBlock, { type: "hero" }>, text: string) {
  if (text === block.title.map(run => run.text).join("")) return block.title;
  const accents = block.title.filter(run => run.tone === "accent" && run.text);
  const accent = accents.length === 1 ? accents[0].text : "";
  const at = accent && text.indexOf(accent) === text.lastIndexOf(accent) ? text.indexOf(accent) : -1;
  const plain = (value: string) => {
    const chars = Array.from(value);
    return Array.from({ length: Math.ceil(chars.length / EDITORIAL_LIMITS.heading) }, (_, i) => ({
      text: chars.slice(i * EDITORIAL_LIMITS.heading, (i + 1) * EDITORIAL_LIMITS.heading).join(""),
    }));
  };
  return at >= 0 ? [...plain(text.slice(0, at)), { text: accent, tone: "accent" as const }, ...plain(text.slice(at + accent.length))]
    : text ? plain(text) : [{ text: "" }];
}

function BlockFields({ block, original, change, zh }: { block: EditorialBlock; original: EditorialBlock; change: (block: EditorialBlock) => void; zh: boolean }) {
  const tr = (cn: string, en: string) => zh ? cn : en;
  const field = (label: string, value: string, update: (value: string) => void, long = false) =>
    <label className="field"><span>{label}</span>{long ? <textarea aria-label={label} rows={3} value={value} onChange={e => update(e.target.value)} />
      : <input aria-label={label} value={value} onChange={e => update(e.target.value)} />}</label>;
  switch (block.type) {
    case "hero": return <>{field(tr("标题", "Title"), block.title.map(run => run.text).join(""), text => change({ ...block, title: titleRuns(original.type === "hero" ? original : block, text) }), true)}</>;
    case "section-header": return field(tr("标题", "Title"), block.title, title => change({ ...block, title }));
    case "paragraph": return field(tr("正文", "Body"), block.text, text => change({ ...block, text }), true);
    case "callout": return <>{field(tr("标题", "Title"), block.title ?? "", title => change({ ...block, title }))}{field(tr("正文", "Body"), block.text, text => change({ ...block, text }), true)}</>;
    case "quote": return <>{field(tr("引用内容", "Quote"), block.text, text => change({ ...block, text }), true)}{field(tr("出处", "Source"), block.attribution ?? "", attribution => change({ ...block, attribution }))}</>;
    case "columns": return <label className="field"><span>{tr("双栏比例", "Column ratio")}</span><select aria-label={tr("双栏比例", "Column ratio")} value={block.ratio} onChange={e => {
      const ratio = e.target.value; if (ratio === "equal" || ratio === "1:2" || ratio === "2:1") change({ ...block, ratio });
    }}><option value="equal">{tr("等宽", "Equal")}</option><option value="1:2">1:2</option><option value="2:1">2:1</option></select></label>;
    case "card-grid": case "steps": case "comparison": {
      const update = (i: number, patch: { title?: string; body?: string }) => {
        const items = block.items.map((item, j) => j === i ? { ...item, ...patch } : item);
        change(block.type === "comparison" ? { ...block, items: [items[0], items[1]] } : { ...block, items });
      };
      return <>{block.type === "card-grid" && block.title !== undefined ? field(tr("标题", "Title"), block.title, title => change({ ...block, title })) : null}
        {block.items.map((item, i) => <div className="native-item" key={i}>{field(tr("标题 ", "Title ") + (i + 1), item.title, title => update(i, { title }))}
          {field(tr("正文 ", "Body ") + (i + 1), item.body, body => update(i, { body }), true)}</div>)}</>;
    }
    case "metrics": return <>{block.items.map((item, i) => <div className="native-item" key={i}>
      {field(tr("名称 ", "Label ") + (i + 1), item.label, label => change({ ...block, items: block.items.map((x, j) => j === i ? { ...x, label } : x) }))}
      {field(tr("数值 ", "Value ") + (i + 1), item.value, value => change({ ...block, items: block.items.map((x, j) => j === i ? { ...x, value } : x) }))}</div>)}</>;
    case "diagram": case "divider": return <p className="hint">{tr("保留原有内容，可移动、复制或删除。", "Original content is preserved; move, copy or delete this block.")}</p>;
  }
}

export function NativeEditorialEditor({ note, selectedId, onSelect }: { note: NoteStructure; selectedId?: string; onSelect: (id: string) => void }) {
  const t = useT().content.nativeEditorial;
  const zh = usePreferences(s => s.locale) !== "en";
  const tr = (cn: string, en: string) => zh ? cn : en;
  const document = note.editorialDocument!;
  const at = locateEditorialBlock(document, selectedId ?? "") ?? locateEditorialBlock(document, document.blocks[0].id)!;
  const { block, siblings, parent } = at;
  const index = siblings.indexOf(block);
  const [draft, setDraft] = useState<{ original: EditorialBlock; value: EditorialBlock } | null>(null);
  const [message, setMessage] = useState("");
  const settings = useNoteStore(s => s.settings);
  const undo = useNoteStore(s => s.diagramUndo.length), redo = useNoteStore(s => s.diagramRedo.length);
  const value = draft?.original === block ? draft.value : block;
  useEffect(() => { setDraft(null); setMessage(""); }, [block]);
  useEffect(() => {
    const el = Array.from(window.document.querySelectorAll<HTMLElement>(".workspace .note-page [data-editorial-id]")).find(node => node.dataset.editorialId === block.id);
    el?.classList.add("native-editor-selected");
    return () => el?.classList.remove("native-editor-selected");
  }, [document, block.id]);
  function commit(next: EditorialDocument) {
    if (next === document || !isEditorialDocument(next)) { setMessage(t.invalid); return false; }
    const state = useNoteStore.getState();
    if (state.note !== note) return false;
    state.updateDiagram(current => current === note ? nativeEditorialNote(next, current) : current);
    setDraft(null); setMessage(""); return true;
  }
  const edit = (change: (items: EditorialBlock[]) => EditorialBlock[]) => commit(editEditorialSiblings(document, block.id, change));
  const select = (id: string) => { setDraft(null); setMessage(""); onSelect(id); };
  const name = (item: EditorialBlock) => labels[item.type][zh ? 0 : 1];
  const blocks = document.blocks.flatMap<EditorialBlock>(item => item.type === "columns" ? [item, ...item.columns.flat()] : [item]);
  const history = (redo: boolean) => { setDraft(null); setMessage(""); const state = useNoteStore.getState(); if (redo) state.redoDiagram(); else state.undoDiagram(); };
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
    <h3>{t.heading}</h3><p className="hint">{t.description}</p>
    <div className="button-row native-actions">
      <button type="button" className="btn btn-secondary" disabled={!undo} onClick={() => history(false)}>{tr("撤销", "Undo")}</button>
      <button type="button" className="btn btn-secondary" disabled={!redo} onClick={() => history(true)}>{tr("重做", "Redo")}</button>
    </div>
    <label className="field"><span>{tr("选择模块", "Choose block")}</span><select aria-label={tr("选择模块", "Choose block")} value={block.id} onChange={e => select(e.target.value)}>
      {blocks.map((item, i) => <option key={item.id} value={item.id}>{i + 1}. {name(item)}{item.type !== "columns" && editorialBlockText(item)[0] ? " · " + Array.from(editorialBlockText(item)[0]).slice(0, 24).join("") : ""}</option>)}
    </select></label>
    <BlockFields block={value} original={block} zh={zh} change={next => setDraft({ original: block, value: next })} />
    {value !== block ? <div className="button-row native-actions"><button type="button" className="btn btn-primary" onClick={() => edit(items => items.map(item => item === block ? value : item))}>{tr("应用修改", "Apply changes")}</button>
      <button type="button" className="btn btn-secondary" onClick={() => { setDraft(null); setMessage(""); }}>{tr("取消", "Cancel")}</button></div> : null}
    {block.type !== "hero" ? <div className="button-row native-actions">
      <button type="button" className="btn btn-secondary" disabled={index === 0 || siblings[index - 1]?.type === "hero"} onClick={() => commit(moveEditorialBlock(document, block.id, -1))}>{tr("上移", "Move up")}</button>
      <button type="button" className="btn btn-secondary" disabled={index === siblings.length - 1} onClick={() => commit(moveEditorialBlock(document, block.id, 1))}>{tr("下移", "Move down")}</button>
      <button type="button" className="btn btn-secondary" onClick={() => { const copy = copyEditorialBlock(document, block); if (edit(items => [...items.slice(0, index + 1), copy, ...items.slice(index + 1)])) select(copy.id); }}>{tr("复制", "Copy")}</button>
      <button type="button" className="btn btn-secondary" disabled={!!parent && siblings.length === 1} onClick={() => { if (edit(items => items.filter(item => item !== block))) select(siblings[index + 1]?.id ?? siblings[index - 1]?.id ?? parent?.id ?? document.blocks[0].id); }}>{tr("删除", "Delete")}</button>
    </div> : null}
    <label className="field"><span>{tr("添加模块", "Add block")}</span><select aria-label={tr("添加模块", "Add block")} value="" disabled={document.blocks.length >= EDITORIAL_LIMITS.rootBlocks} onChange={e => {
      const type = editorialInsertTypes.find(item => item === e.target.value);
      if (!type) return;
      const added = newEditorialBlock(document, type);
      if (commit({ ...document, blocks: [...document.blocks, added] })) select(added.id);
    }}><option value="">{tr("选择类型…", "Choose a type…")}</option>{editorialInsertTypes.map(type => <option key={type} value={type}>{labels[type][zh ? 0 : 1]}</option>)}</select></label>
    <button type="button" className="btn btn-secondary" onClick={exportRequest}>{t.exportRequest}</button>
    <p className="hint">{t.exportHint}</p>
    {settings.layout !== "editorial" ? <p className="hint is-warn">{t.layoutLocked}</p> : null}
    {message ? <p className="hint is-warn" role="alert">{message}</p> : null}
  </div>;
}
