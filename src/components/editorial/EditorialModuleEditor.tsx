import { useEffect, useState, type ReactNode } from "react";
import { SECTION_PRESENTATIONS, validTitleAccent, isSectionPresentation, isCardColumns, type SectionPresentation } from "../../../shared/editorial-composition.ts";
import { applyModuleContent, applyModuleFields, moduleFieldsFor, moduleItemLimit, setModuleCardColumns, type ModuleFields } from "../../../shared/editorial-edit.ts";
import { NOTE_LIMITS, type NoteSection } from "../../../shared/note.ts";
import { useT } from "../../i18n/index.ts";

/** Local transaction: only explicit Apply commits changed text to NoteStructure. */
type Draft = { original: NoteSection; role: SectionPresentation; fields: ModuleFields };

function Fields({ role, fields, onChange }: {
  role: SectionPresentation; fields: ModuleFields; onChange: (fields: ModuleFields) => void;
}) {
  const t = useT().content.editorial;
  if (fields.kind === "columns") return <div className="module-column-fields">
    {fields.parts.map((part, i) => <label className="field" key={i}>
      <span>{i === 0 ? t.leftColumn : t.rightColumn}</span>
      <textarea rows={3} maxLength={NOTE_LIMITS.content} value={part}
        onChange={(e) => onChange({ kind: "columns", parts: i === 0 ? [e.target.value, fields.parts[1]] : [fields.parts[0], e.target.value] })} />
    </label>)}
  </div>;

  if (fields.kind === "items") {
    const items = fields.items;
    const max = moduleItemLimit(role);
    const changeItem = (i: number, key: "title" | "body", value: string) =>
      onChange({ kind: "items", items: items.map((item, j) => j === i ? { ...item, [key]: value } : item) });
    const moveItem = (i: number, delta: number) => {
      const next = [...items];
      [next[i], next[i + delta]] = [next[i + delta], next[i]];
      onChange({ kind: "items", items: next });
    };
    return <div className="module-item-fields">
      {items.map((item, i) => <div className="module-item" key={i}>
        <div className="module-item-head">
          <span>{String(i + 1).padStart(2, "0")}</span>
          <button type="button" className="icon-btn" aria-label={t.itemUp(i + 1)} disabled={i === 0} onClick={() => moveItem(i, -1)}>↑</button>
          <button type="button" className="icon-btn" aria-label={t.itemDown(i + 1)} disabled={i === items.length - 1} onClick={() => moveItem(i, 1)}>↓</button>
          <button type="button" className="icon-btn" aria-label={t.itemRemove(i + 1)} disabled={items.length <= 2}
            onClick={() => onChange({ kind: "items", items: items.filter((_, j) => j !== i) })}>×</button>
        </div>
        <label className="field">
          <span>{role === "metrics" ? t.metricLabel : t.itemTitle}</span>
          <input type="text" aria-label={t.itemTitleLabel(i + 1)} maxLength={120} value={item.title}
            onChange={(e) => changeItem(i, "title", e.target.value)} />
        </label>
        <label className="field">
          <span>{role === "metrics" ? t.metricValue : t.itemBody}</span>
          <input type="text" aria-label={t.itemBodyLabel(i + 1)} maxLength={role === "metrics" ? 32 : 600} value={item.body}
            onChange={(e) => changeItem(i, "body", e.target.value)} />
        </label>
      </div>)}
      {items.length < max ? <button type="button" className="btn btn-link"
        onClick={() => onChange({ kind: "items", items: [...items, { title: "", body: "" }] })}>{t.addItem}</button> : null}
    </div>;
  }

  return <label className="field">
    <span>{fields.kind === "raw" ? t.formatText : t.editText}</span>
    <textarea rows={4} maxLength={NOTE_LIMITS.content} value={fields.text}
      onChange={(e) => onChange({ ...fields, text: e.target.value })} />
  </label>;
}

export function EditorialModuleEditor({ section, index, onCommit, children, allowedRoles = SECTION_PRESENTATIONS, enabled = true }: {
  section: NoteSection; index: number; onCommit: (next: NoteSection) => void; children: ReactNode; allowedRoles?: readonly SectionPresentation[]; enabled?: boolean;
}) {
  const t = useT().content.editorial;
  const [draft, setDraft] = useState<Draft | null>(null);
  // Moving, replacing, or otherwise editing a section invalidates its pending
  // transaction. Never apply an old draft to a different section at this index.
  useEffect(() => {
    setDraft((current) => current?.original === section ? current : null);
  }, [section]);
  const active = enabled && draft?.original === section ? draft : null;
  const role = section.presentation ?? "paragraph";
  const open = (nextRole: SectionPresentation) =>
    setDraft({ original: section, role: nextRole, fields: moduleFieldsFor(section, nextRole) });
  const candidate = active ? applyModuleFields(section, active.role, active.fields) : null;

  function choose(value: string) {
    if (!isSectionPresentation(value) || !allowedRoles.includes(value) || value === role) return;
    const next = applyModuleContent(section, value, section.content);
    if (next) onCommit(next);
    else open(value);
  }

  return <div className={enabled ? "editorial-module-controls" : "plain-module-fields"} data-module-section={enabled ? index : undefined}>
    {enabled ? <div className="module-selector">
      <label className="field">
        <span>{t.moduleType}</span>
        <select aria-label={t.moduleTypeLabel(index + 1)} disabled={!!active}
          value={active?.role ?? role} onChange={(e) => choose(e.target.value)}>
          {allowedRoles.map((value) => <option key={value} value={value}>{t.roles[value]}</option>)}
        </select>
      </label>
      {!active ? <button type="button" className="btn btn-secondary btn-small"
        aria-label={t.editModuleLabel(index + 1)} onClick={() => open(role)}>{t.editModule}</button> : null}
    </div> : null}
    {enabled && !active && role === "card-grid" ? <label className="field">
      <span>{t.cardColumns}</span>
      <select aria-label={t.cardColumnsLabel(index + 1)} value={section.cardColumns ?? "auto"} onChange={(e) => {
        const value = Number(e.target.value);
        if (e.target.value === "auto") onCommit(setModuleCardColumns(section, undefined));
        else if (isCardColumns(value)) onCommit(setModuleCardColumns(section, value));
      }}>
        <option value="auto">{t.autoColumns}</option>
        {[2, 3, 4].map((value) => <option key={value} value={value}>{t.columnsCount(value)}</option>)}
      </select>
    </label> : null}
    {active ? <div className="module-draft" aria-label={t.editModuleLabel(index + 1)}>
      <p className="hint">{t.formats[active.role]}</p>
      {active.role === "metrics" || active.role === "quote" ? <p className="hint">{t.manualEvidence}</p> : null}
      {active.role !== "paragraph" && section.highlights.length > 0
        ? <p className="hint is-warn">{t.keepHighlights}</p> : null}
      <Fields role={active.role} fields={active.fields} onChange={(fields) => setDraft({ ...active, fields })} />
      <p className="hint" role="status">{candidate ? t.applyHint : t.invalidFormat}</p>
      <div className="module-actions">
        <button type="button" className="btn btn-primary btn-small" disabled={!candidate}
          aria-label={t.applyModuleLabel(index + 1)}
          onClick={() => { if (candidate) { onCommit(candidate); setDraft(null); } }}>{t.apply}</button>
        <button type="button" className="btn btn-link" onClick={() => setDraft(null)}>{t.cancel}</button>
      </div>
    </div> : children}
  </div>;
}

export function EditorialTitleAccent({ title, accent, onCommit }: {
  title: string; accent?: string; onCommit: (accent: string | undefined) => void;
}) {
  const t = useT().content.editorial;
  const [value, setValue] = useState(accent ?? "");
  const valid = value === "" || validTitleAccent(title, value);
  return <div className="editorial-title-control">
    <label className="field">
      <span>{t.titleAccent}</span>
      <input type="text" value={value} maxLength={NOTE_LIMITS.title} onChange={(e) => setValue(e.target.value)} />
    </label>
    <p className={valid ? "hint" : "hint is-warn"}>{t.titleAccentHint}</p>
    <div className="module-actions">
      <button type="button" className="btn btn-secondary btn-small" disabled={!valid || value === (accent ?? "")}
        onClick={() => onCommit(value || undefined)}>{t.applyAccent}</button>
      <button type="button" className="btn btn-link" disabled={!value && !accent}
        onClick={() => { setValue(""); onCommit(undefined); }}>{t.clearAccent}</button>
    </div>
  </div>;
}
