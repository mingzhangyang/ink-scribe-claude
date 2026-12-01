import { isEditorialDocument, type EditorialBlock, type EditorialDocument, type EditorialLeaf } from "./editorial.ts";
export type Location = { parent?: string; column?: 0 | 1 };
export function listAt(doc: EditorialDocument, location: Location): EditorialBlock[] {
  if (!location.parent) return doc.blocks;
  const parent = doc.blocks.find(b => b.id === location.parent);
  return parent?.type === "columns" ? parent.columns[location.column ?? 0] : [];
}
export function editList(doc: EditorialDocument, location: Location, edit: (blocks: EditorialBlock[]) => EditorialBlock[]): EditorialDocument {
  if (location.parent && !doc.blocks.some(b => b.id === location.parent && b.type === "columns")) return doc;
  const before = listAt(doc, location);
  const after = edit(before);
  if (after === before) return doc;
  const next = !location.parent ? { ...doc, blocks: after } : { ...doc, blocks: doc.blocks.map(b => {
    if (b.id !== location.parent || b.type !== "columns") return b;
    const columns = [...b.columns] as typeof b.columns;
    columns[location.column ?? 0] = after as EditorialLeaf[];
    return { ...b, columns };
  }) };
  return isEditorialDocument(next) ? next : doc;
}
export function freshId(doc: EditorialDocument): string {
  const ids = new Set(doc.blocks.flatMap(b => b.type === "columns" ? [b.id, ...b.columns.flat().map(c => c.id)] : [b.id]));
  let i = 1; while ([...ids].some(id => id === "block-" + i || id.startsWith("block-" + i + "-"))) i++;
  return "block-" + i;
}
export function reorder(doc: EditorialDocument, location: Location, from: string, to: string): EditorialDocument {
  return editList(doc, location, blocks => {
    const a = blocks.findIndex(b => b.id === from), b = blocks.findIndex(b => b.id === to);
    if (a < 0 || b < 0 || a === b || blocks[a].type === "hero" || blocks[b].type === "hero") return blocks;
    const next = [...blocks]; next.splice(b, 0, ...next.splice(a, 1)); return next;
  });
}
export const blockTypes = ["section-header","paragraph","columns","card-grid","steps","metrics","comparison","callout","quote","diagram","divider"] as const;
export function newBlock(doc: EditorialDocument, type: typeof blockTypes[number]): EditorialBlock {
  const id = freshId(doc), card = { title: "", body: "" };
  switch(type) {
    case "section-header": return {id,type,title:""};
    case "paragraph": return {id,type,text:"",highlights:[]};
    case "columns": return {id,type,ratio:"equal",columns:[[{id:id+"-left",type:"paragraph",text:""}],[{id:id+"-right",type:"paragraph",text:""}]]};
    case "card-grid": return {id,type,columns:2,items:[card]};
    case "steps": return {id,type,items:[card]};
    case "metrics": return {id,type,items:[{label:"",value:""}]};
    case "comparison": return {id,type,items:[card,{...card}]};
    case "callout": return {id,type,text:"",tone:"neutral"};
    case "quote": return {id,type,text:""};
    case "diagram": return {id,type,diagram:{afterSection:0,template:"right-triangle",params:{legRatio:1}}};
    case "divider": return {id,type};
  }
}
