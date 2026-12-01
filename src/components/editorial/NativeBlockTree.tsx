import { useEffect, useState } from "react";
import { DIAGRAM_TEMPLATES } from "../../../shared/diagram.ts";
import type { EditorialBlock, EditorialDocument } from "../../../shared/editorial.ts";
import { blockTypes, editList, freshId, newBlock, reorder, type Location } from "../../../shared/native-tree.ts";
import { useNoteStore } from "../../state/store.ts";
import { usePreferences } from "../../state/preferences.ts";

type Value = string | number | boolean | Value[] | { [key: string]: Value };
const optional: Record<string, Record<string, Value>> = {
  hero:{eyebrow:"",subtitle:"",date:""}, "section-header":{number:"",eyebrow:""}, paragraph:{highlights:[]},
  "card-grid":{title:""}, callout:{title:"",tone:"neutral"}, quote:{attribution:""},
};
function editable(b: EditorialBlock): Value {
  const v = structuredClone(b) as unknown as Record<string, Value>;
  if (b.type==="columns") delete v.columns;
  if (b.type==="hero") v.title=b.title.map(run=>({tone:"ink",...run}));
  if (b.type==="card-grid"||b.type==="steps"||b.type==="comparison") v.items=b.items.map(item=>({eyebrow:"",...item}));
  if (b.type==="metrics") v.items=b.items.map(item=>({detail:"",...item}));
  if (b.type==="diagram") {
    const d=b.diagram;
    v.diagram={caption:"",handDrawn:false,...d,...(d.template==="coordinate-plane"?{params:{function:"none",keyPoints:false,...d.params}}:{})} as unknown as Value;
  }
  return {...optional[b.type],...v};
}
function Fields({ value, change, name, zh }: { value: Value; change: (v: Value) => void; name: string; zh: boolean }) {
  if (Array.isArray(value)) return <fieldset className="field"><legend>{name}</legend>
    {value.map((v,i)=><div key={i}><Fields value={v} name={name+" "+(i+1)} zh={zh} change={next=>change(value.map((x,j)=>j===i?next:x))}/>
      <button type="button" disabled={name==="comparison-items"||(["at","from","to","center"].includes(name))||value.length<=(name==="highlights"?0:1)} onClick={()=>change(value.filter((_,j)=>i!==j))}>{zh?"移除":"Remove"}</button></div>)}
    <button type="button" disabled={name==="comparison-items"||["at","from","to","center"].includes(name)} onClick={()=>change([...value, value.length?structuredClone(value[value.length-1]):""])}>{zh?"添加项目":"Add item"}</button></fieldset>;
  if (typeof value==="object" && "template" in value && "afterSection" in value) return <fieldset className="field"><legend>{zh?"图形模板":"Diagram template"}</legend><select aria-label={zh?"图形模板":"Diagram template"} value={String(value.template)} onChange={e=>{const template=e.target.value;const params: Record<string,Value> = template==="inclined-plane"?{thetaDeg:30,friction:false}:template==="number-line"?{start:0,end:10,step:1}:template==="coordinate-plane"?{grid:true,quadrants:"all",function:"none",keyPoints:false}:{legRatio:1};change({...value,template,params});}}>{DIAGRAM_TEMPLATES.map(t=><option key={t}>{t}</option>)}</select>{Object.entries(value).filter(([k])=>k!=="template"&&k!=="afterSection").map(([k,v])=><Fields key={k} name={k} value={v} zh={zh} change={next=>change({...value,[k]:next})}/>)}</fieldset>;
  if (typeof value==="object") return <>{Object.entries(value).filter(([k,v])=>k!=="id"&&k!=="type"&&v!==undefined).map(([k,v])=><Fields key={k} name={k==="items"&&value.type==="comparison"?"comparison-items":k==="tone"&&("text" in value)&&!("type" in value)?"title-tone":k} value={v} zh={zh} change={next=>change({...value,[k]:next})}/>)}</>;
  const choices: Record<string, Value[]> = {ratio:["equal","1:2","2:1"],"title-tone":["ink","accent"],tone:["neutral","accent","contrast"],columns:[2,3,4],quadrants:["all","first"],function:["none","linear","quadratic","sine","cosine","exponential","logarithm"]};
  return <label className="field"><span>{name}</span>{choices[name]?<select value={String(value)} onChange={e=>change(typeof value==="number"?Number(e.target.value):e.target.value)}>{choices[name].map(v=><option key={String(v)}>{String(v)}</option>)}</select>:typeof value==="boolean"?<input type="checkbox" checked={value} onChange={e=>change(e.target.checked)}/>:typeof value==="number"?<input type="number" value={value} onChange={e=>change(Number(e.target.value))}/>:<textarea rows={2} value={value} onChange={e=>change(e.target.value)}/>}</label>;
}
export function NativeBlockTree({document,commit,disabled}:{document:EditorialDocument;commit:(doc:EditorialDocument)=>void;disabled:boolean}) {
  const zh=usePreferences(s=>s.locale)!=="en";
  const [selected,setSelected]=useState(document.blocks[0].id);
  const [folded,setFolded]=useState<string[]>([]);
  const [drag,setDrag]=useState<string|null>(null);
  const [error,setError]=useState(false);
  const [fieldDraft,setFieldDraft]=useState<{id:string;original:EditorialBlock;value:Value}|null>(null);
  const undo=useNoteStore(s=>s.diagramUndo.length), redo=useNoteStore(s=>s.diagramRedo.length);
  useEffect(()=>{const handler=(e:Event)=>{setSelected((e as CustomEvent<string>).detail);setFolded([]);setFieldDraft(null);};window.addEventListener("native-editorial-select",handler);return()=>window.removeEventListener("native-editorial-select",handler);},[]);
  useEffect(()=>{
    const elements=Array.from(window.document.querySelectorAll<HTMLElement>("[data-editorial-id]"));
    const el=elements.find(e=>e.dataset.editorialId===selected);
    if (!disabled) el?.classList.add("native-editor-selected");
    return ()=>el?.classList.remove("native-editor-selected");
  },[selected,document,disabled]);
  useEffect(()=>{if(!document.blocks.some(b=>b.id===selected||b.type==="columns"&&b.columns.some(col=>col.some(c=>c.id===selected))))setSelected(document.blocks[0].id);},[document,selected]);
  function apply(next:EditorialDocument){setError(next===document);if(next!==document){commit(next);setFieldDraft(null);}}
  function select(id:string){setSelected(id);setFolded(old=>old.filter(x=>x!==id));setFieldDraft(null);const el=Array.from(window.document.querySelectorAll<HTMLElement>("[data-editorial-id]")).find(e=>e.dataset.editorialId===id);el?.scrollIntoView({block:"nearest"});}
  function renderList(blocks:EditorialBlock[],location:Location){
    return <div className="native-tree-list">{blocks.map((b,i)=><div key={b.id} className="native-tree-node">
      <div className="native-tree-row" draggable={!disabled&&b.type!=="hero"} onDragStart={e=>{e.stopPropagation();setDrag(b.id);e.dataTransfer.setData("text/plain",b.id);}} onDragEnd={()=>setDrag(null)} onDragOver={e=>{if(drag&&blocks.some(x=>x.id===drag))e.preventDefault();}} onDrop={e=>{e.preventDefault();e.stopPropagation();if(drag&&!disabled)apply(reorder(document,location,drag,b.id));setDrag(null);}}>
        <button type="button" aria-pressed={selected===b.id} onClick={()=>select(b.id)}>{b.type} · {b.id}</button>
        <button type="button" aria-label={zh?"折叠或展开":"Collapse or expand"} aria-expanded={!folded.includes(b.id)} onClick={()=>setFolded(old=>old.includes(b.id)?old.filter(x=>x!==b.id):[...old,b.id])}>{folded.includes(b.id)?"+":"−"}</button>
        <button type="button" aria-label={zh?"上移":"Move up"} disabled={disabled||i===0||b.type==="hero"||blocks[i-1]?.type==="hero"} onClick={()=>apply(reorder(document,location,b.id,blocks[i-1].id))}>↑</button>
        <button type="button" aria-label={zh?"下移":"Move down"} disabled={disabled||i===blocks.length-1||b.type==="hero"} onClick={()=>apply(reorder(document,location,b.id,blocks[i+1].id))}>↓</button>
        <button type="button" disabled={disabled||b.type==="hero"} onClick={()=>{const id=freshId(document);const copy=structuredClone(b);copy.id=id;if(copy.type==="columns")copy.columns.forEach((col,j)=>col.forEach((child,k)=>child.id=id+"-"+j+"-"+k));apply(editList(document,location,items=>[...items.slice(0,i+1),copy,...items.slice(i+1)]));}}>{zh?"复制":"Copy"}</button>
        <button type="button" disabled={disabled||b.type==="hero"||!!location.parent&&blocks.length===1} onClick={()=>apply(editList(document,location,items=>items.filter(x=>x.id!==b.id)))}>{zh?"删除":"Delete"}</button>
      </div>
      {!folded.includes(b.id)&&selected===b.id&&!disabled?<div className="native-tree-fields">
        <Fields name={b.type} zh={zh} value={fieldDraft?.original===b?fieldDraft.value:editable(b)} change={value=>setFieldDraft({id:b.id,original:b,value})}/>
        <button type="button" disabled={fieldDraft?.original!==b} onClick={()=>{if(fieldDraft?.original!==b)return;const next={...b,...fieldDraft.value as object,...(b.type==="columns"?{columns:b.columns}:{})} as EditorialBlock;apply(editList(document,location,items=>items.map(x=>x.id===b.id?next:x)));}}>{zh?"应用字段":"Apply fields"}</button>
      </div>:null}
      {!folded.includes(b.id)&&b.type==="columns"?b.columns.map((col,j)=><section key={j}><small>{zh?"栏":"Column"} {j+1}</small>{renderList(col,{parent:b.id,column:j as 0|1})}</section>):null}
    </div>)}<label className="field"><span>{zh?"添加模块":"Add block"}</span><select disabled={disabled} value="" onChange={e=>{const type=blockTypes.find(t=>t===e.target.value);if(type){const block=newBlock(document,type);const next=editList(document,location,items=>[...items,block]);apply(next);if(next!==document)setSelected(block.id);}}}><option value="">＋</option>{blockTypes.filter(t=>!location.parent||t!=="columns").map(t=><option key={t}>{t}</option>)}</select></label></div>;
  }
  return <section className="native-tree"><div className="button-row"><button type="button" disabled={disabled||!undo} onClick={()=>{useNoteStore.getState().undoDiagram();setFieldDraft(null);}}>{zh?"撤销":"Undo"}</button><button type="button" disabled={disabled||!redo} onClick={()=>{useNoteStore.getState().redoDiagram();setFieldDraft(null);}}>{zh?"重做":"Redo"}</button></div>{renderList(document.blocks,{})}{error?<p role="alert">{zh?"操作不符合文档限制，请检查字段或模块数量。":"Invalid fields or document limits."}</p>:null}</section>;
}
