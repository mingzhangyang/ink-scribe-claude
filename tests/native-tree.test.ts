import { describe, expect, it } from "vitest";
import { isEditorialDocument, type EditorialDocument } from "../shared/editorial.ts";
import { blockTypes, editList, newBlock, reorder, freshId } from "../shared/native-tree.ts";
const doc: EditorialDocument = {kind:"editorial",schemaVersion:1,language:"en",blocks:[{id:"hero",type:"hero",title:[{text:"Title"}]}]};
describe("native tree",()=>{
 it("creates valid defaults for every module",()=>{for(const type of blockTypes) expect(isEditorialDocument({...doc,blocks:[...doc.blocks,newBlock(doc,type)]})).toBe(true);});
 it("protects hero and column minimum",()=>{const next=editList(doc,{},b=>[...b,newBlock(doc,"columns")]);expect(editList(next,{parent:next.blocks[1].id,column:0},()=>[])).toBe(next);expect(editList(next,{},b=>b.slice(1))).toBe(next);expect(reorder(next,{},next.blocks[1].id,"hero")).toBe(next);});
 it("reorders siblings without changing content",()=>{const a=editList(doc,{},b=>[...b,newBlock(doc,"paragraph")]);const b=editList(a,{},items=>[...items,newBlock(a,"quote")]);const next=reorder(b,{},b.blocks[2].id,b.blocks[1].id);expect(next.blocks).toEqual([b.blocks[0],b.blocks[2],b.blocks[1]]);expect(reorder(next,{},"missing",next.blocks[1].id)).toBe(next);});
 it("avoids child ID collisions",()=>{const next=editList(doc,{},b=>[...b,{id:"block-1-left",type:"paragraph",text:""}]);expect(freshId(next)).toBe("block-2");});
});
