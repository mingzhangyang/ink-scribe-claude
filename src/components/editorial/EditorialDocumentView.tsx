import type { ReactNode } from "react";
import type { EditorialBlock, EditorialCard, EditorialDocument } from "../../../shared/editorial.ts";
import { hashString } from "../../lib/random.ts";
import { DiagramBlockView } from "../note/DiagramBlock.tsx";
import { HandContent } from "../note/HandText.tsx";

function Text({ children, className }: { children: string; className?: string }) {
  return <span className={className} data-fit-text>{children}</span>;
}

function Card({ card, number }: { card: EditorialCard; number?: number }) {
  return (
    <div className="editorial-card">
      {number !== undefined ? <Text className="editorial-number">{String(number).padStart(2, "0")}</Text> : null}
      {card.eyebrow ? <Text className="editorial-eyebrow">{card.eyebrow}</Text> : null}
      <strong><Text>{card.title}</Text></strong>
      <Text className="editorial-card-body">{card.body}</Text>
    </div>
  );
}

/** Deterministic flow renderer; accepts only the typed, validated content contract.
 * The surrounding canvas owns page size, paper, fonts, fit and export. */
export function EditorialDocumentView({ document, seed, naturalness = 0, footer }: {
  document: EditorialDocument; seed: number; naturalness?: number; footer?: ReactNode;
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
          {block.date ? <Text className="editorial-date">{block.date}</Text> : null}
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
        content = <HandContent text={block.text} highlights={block.highlights} colorOffset={offsets.get(block.id)} seed={blockSeed} naturalness={naturalness} />;
        break;
      case "columns":
        content = <div className={"editorial-columns editorial-ratio-" + block.ratio.replace(":", "-")}>
          {block.columns.map((column, i) => <div className="editorial-column" key={i}>{column.map(render)}</div>)}
        </div>;
        break;
      case "card-grid":
        content = <>{block.title ? <h2 className="editorial-small-heading"><Text>{block.title}</Text></h2> : null}
          <div className={"editorial-grid editorial-grid-" + block.columns}>
            {block.items.map((card, i) => <Card key={i} card={card} />)}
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
    return <div key={block.id} className="editorial-block" data-editorial-block={block.type} data-editorial-id={block.id}>{content}</div>;
  };

  return (
    <article className="note-body editorial-document" lang={document.language === "zh" ? "zh-CN" : "en"}
      data-editorial-version={document.schemaVersion} data-fit>
      {document.blocks.map(render)}
      {footer}
    </article>
  );
}
