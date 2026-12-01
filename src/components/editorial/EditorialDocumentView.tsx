import type { ReactNode } from "react";
import type { EditorialBlock, EditorialCard, EditorialDocument } from "../../../shared/editorial.ts";
import type { NoteStyle } from "../../../shared/options.ts";
import { hashString } from "../../lib/random.ts";
import { DiagramBlockView } from "../note/DiagramBlock.tsx";
import { HandContent } from "../note/HandText.tsx";

function Text({ children, className, editTarget }: { children: string; className?: string; editTarget?: string }) {
  return <span className={className} data-content-id={editTarget} data-fit-text>{children}</span>;
}

function Card({ card, number, editTarget }: { card: EditorialCard; number?: number; editTarget?: string }) {
  return (
    <div className="editorial-card" data-content-id={editTarget}>
      {number !== undefined ? <Text className="editorial-number">{String(number).padStart(2, "0")}</Text> : null}
      {card.eyebrow ? <Text className="editorial-eyebrow">{card.eyebrow}</Text> : null}
      <strong><Text>{card.title}</Text></strong>
      <Text className="editorial-card-body">{card.body}</Text>
    </div>
  );
}

/** Shared semantic block renderer. Notebook sections own their heading,
 * selection and diagram flow; embedded modules add no inspector targets. */
export function EditorialBlockView({ block, seed, naturalness = 0, projected = false, embedded = false, offsets }: {
  block: EditorialBlock; seed: number; naturalness?: number; projected?: boolean; embedded?: boolean;
  offsets?: ReadonlyMap<string, number>;
}): ReactNode {
  // The deterministic legacy projection keeps NoteStructure authoritative.
  // Map each projected root back to its originating field, not to a native ID.
  // Nested column leaves inherit their root's target. Native IDs stay opaque.
  const editTarget = (block: EditorialBlock): string | undefined => {
    if (!projected) return "native:" + block.id;
    if (block.type === "hero") return "title";
    if (block.id === "legacy-cues") return "cues";
    if (block.id === "legacy-summary") return "summary";
    if (block.type === "diagram") return "section:" + block.diagram.afterSection;
    const match = /^legacy-(heading|paragraph)-(\d+)$/.exec(block.id);
    return match ? (match[1] === "heading" ? "heading:" : "section:") + match[2] : undefined;
  };
  const render = (block: EditorialBlock): ReactNode => {
    const blockSeed = (seed + hashString(block.id)) >>> 0;
    let content: ReactNode;
    switch (block.type) {
      case "hero":
        content = <header className="editorial-hero">
          {block.eyebrow ? <Text className="editorial-eyebrow">{block.eyebrow}</Text> : null}
          <h1 className="note-title editorial-title">{block.title.map((run, i) => (
            <Text key={i} className={run.tone === "accent" ? "editorial-emphasis" : undefined}>{run.text}</Text>
          ))}</h1>
          {block.subtitle ? <Text className="editorial-eyebrow">{block.subtitle}</Text> : null}
          {block.date ? <Text className="editorial-date" editTarget={projected && !embedded ? "date" : undefined}>{block.date}</Text> : null}
        </header>;
        break;
      case "section-header":
        content = <h2 className="editorial-section-header">
          {block.number ? <Text className="editorial-emphasis editorial-section-number">{block.number}</Text> : null}
          {block.eyebrow ? <Text className="editorial-eyebrow">{block.eyebrow}</Text> : null}
          <Text>{block.title}</Text>
        </h2>;
        break;
      case "paragraph":
        content = <HandContent text={block.text} highlights={block.highlights} colorOffset={offsets?.get(block.id)} seed={blockSeed} naturalness={naturalness} />;
        break;
      case "columns":
        content = <div className={"editorial-columns editorial-ratio-" + block.ratio.replace(":", "-")}>
          {block.columns.map((column, i) => <div className="editorial-column" key={i}>{column.map(render)}</div>)}
        </div>;
        break;
      case "card-grid":
        content = <>{block.title ? <h2 className="editorial-small-heading"><Text>{block.title}</Text></h2> : null}
          <div className={"editorial-grid editorial-grid-" + block.columns}>
            {block.items.map((card, i) => <Card key={i} card={card} editTarget={projected && !embedded && block.id === "legacy-cues" ? `cue:${i}` : undefined} />)}
          </div></>;
        break;
      case "steps":
        content = <ol className={"editorial-steps editorial-grid editorial-grid-" + Math.min(4, block.items.length)}>
          {block.items.map((card, i) => <li key={i}><Card card={card} number={i + 1} /></li>)}
        </ol>;
        break;
      case "metrics":
        content = <dl className={"editorial-metrics editorial-grid editorial-grid-" + block.items.length}>
          {block.items.map((item, i) => <div key={i} className="editorial-metric">
            <dt><Text>{item.label}</Text></dt>
            <dd><Text className="editorial-metric-value">{item.value}</Text>
              {item.detail ? <Text className="editorial-card-body">{item.detail}</Text> : null}</dd>
          </div>)}
        </dl>;
        break;
      case "comparison":
        content = <div className="editorial-grid editorial-grid-2 editorial-comparison">
          {block.items.map((card, i) => <Card key={i} card={card} />)}
        </div>;
        break;
      case "callout":
        content = <aside className={"editorial-callout editorial-tone-" + (block.tone ?? "neutral")}>
          {block.title ? <strong><Text>{block.title}</Text></strong> : null}
          <Text>{block.text}</Text>
        </aside>;
        break;
      case "quote":
        content = <figure className="editorial-quote">
          <blockquote><Text>{block.text}</Text></blockquote>
          {block.attribution ? <figcaption><Text>{block.attribution}</Text></figcaption> : null}
        </figure>;
        break;
      case "diagram":
        content = <DiagramBlockView block={block.diagram} seed={blockSeed} />;
        break;
      case "divider":
        content = <hr className="editorial-divider" />;
        break;
      default: {
        const exhaustive: never = block;
        return exhaustive;
      }
    }
    return <div key={block.id} className="editorial-block" data-editorial-block={block.type} data-editorial-id={block.id} data-content-id={embedded ? undefined : editTarget(block)}>{content}</div>;
  };

  return render(block);
}

/** Deterministic flow renderer; accepts only the typed, validated content contract.
 * The surrounding canvas owns page size, paper, fonts, fit and export. */
export function EditorialDocumentView({ document, seed, naturalness = 0, projected = false, layout = "editorial", footer }: {
  document: EditorialDocument; seed: number; naturalness?: number; projected?: boolean; layout?: NoteStyle; footer?: ReactNode;
}) {
  // Highlight palette slots follow reading order, including in column groups.
  const offsets = new Map<string, number>();
  let offset = 0;
  const count = (block: EditorialBlock) => {
    if (block.type === "paragraph") {
      offsets.set(block.id, offset);
      offset += block.highlights?.length ?? 0;
    } else if (block.type === "columns") {
      block.columns.forEach((column) => column.forEach(count));
    }
  };
  document.blocks.forEach(count);
  const render = (block: EditorialBlock) => <EditorialBlockView key={block.id} block={block} seed={seed}
    naturalness={naturalness} projected={projected} offsets={offsets} />;
  const notebook = layout !== "editorial" && !projected;
  const cornell = notebook && (layout === "hybrid-cornell" || layout === "classic-cornell");
  const journal = notebook && layout === "free-journal";
  // Native documents may contain many more blocks, nested columns and
  // authored details than NoteStructure. Keep the original tree and IDs.
  // Cornell uses only *authored* section headers in its left-hand lane;
  // content without a heading spans the width. Never manufacture cues or
  // a summary from metadata, duplicate a heading, or flatten the tree.
  const groups: { heading?: EditorialBlock; body: EditorialBlock[] }[] = [];
  if (cornell) {
    for (const block of document.blocks.slice(1)) {
      if (block.type === "section-header") groups.push({ heading: block, body: [] });
      else {
        if (!groups.length) groups.push({ body: [] });
        groups[groups.length - 1].body.push(block);
      }
    }
  }

  return (
    <article className={"note-body editorial-document" + (notebook ? " native-notebook notebook-module" : "")}
      lang={document.language === "zh" ? "zh-CN" : "en"}
      data-editorial-version={document.schemaVersion} data-native-layout={notebook ? layout : undefined} data-fit>
      {cornell ? <>
        {render(document.blocks[0])}
        <div className="native-cornell-flow">
          {groups.map(group => <section key={(group.heading ?? group.body[0]).id}
            className="native-cornell-group" data-has-heading={!!group.heading}>
            {group.heading ? <aside className="native-cornell-heading">{render(group.heading)}</aside> : null}
            <div className="native-cornell-body">{group.body.map(render)}</div>
          </section>)}
        </div>
      </> : journal ? <>
        {render(document.blocks[0])}
        <div className="native-journal-grid">
          {document.blocks.slice(1).map((block, i) => <div key={block.id}
            className={"native-journal-item journal-card journal-card-" + i % 4}
            data-native-card={block.type}>{render(block)}</div>)}
        </div>
      </> : document.blocks.map(render)}
      {footer}
    </article>
  );
}
