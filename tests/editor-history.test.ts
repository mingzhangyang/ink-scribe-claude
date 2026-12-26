import { beforeEach, describe, expect, it } from "vitest";
import type { NoteStructure } from "../shared/note.ts";
import { SAMPLE_NOTE, SAMPLE_TEXTS } from "../src/samples.ts";
import { DEFAULT_SETTINGS, useNoteStore } from "../src/state/store.ts";

const note = (title: string): NoteStructure => ({
  title, cues: [], sections: [{ heading: "段落", content: "正文", highlights: [] }], summary: "总结",
});
const state = () => useNoteStore.getState();
const positions = () => state().stickers.map(({ x, y }) => [x, y]);

/** 由“原文甲”生成、带两张贴纸的笔记。 */
function start() {
  state().loadDocument({
    input: { text: "原文甲", template: "general", language: "auto", detail: "standard" },
    note: note("甲"), settings: { ...DEFAULT_SETTINGS, seed: 7 }, aiDoodle: null, source: "local", generatedFrom: "原文甲",
    stickers: [
      { id: "a", type: "star", x: 10, y: 20, rotation: 0, scale: 1 },
      { id: "b", type: "heart", x: 30, y: 40, rotation: 0, scale: 1 },
    ],
  }, null);
}

beforeEach(start);

describe("重新生成记入历史", () => {
  it("撤销恢复手动编辑过的笔记、贴纸、笔迹与来源，重做回到新笔记", () => {
    state().updateNote((n) => ({ ...n, title: "手动改过的标题" }));
    const before = state();
    state().setInput({ text: "原文乙" });
    state().setResult(note("乙"), null, "ai");
    const after = state();
    expect(after.note?.title).toBe("乙");
    expect(after.stickers).toEqual([]);

    state().undoDiagram();
    expect(state()).toMatchObject({
      note: { title: "手动改过的标题" }, stickers: before.stickers, source: "local", generatedFrom: "原文甲", settings: { seed: 7 },
      // 新写的原文不受撤销影响
      input: { text: "原文乙" },
    });
    // 异步结果（AI 插图等）按 noteSerial 判断是否过期
    expect(state().noteSerial).toBeGreaterThan(after.noteSerial);

    state().undoDiagram();
    expect(state().note?.title).toBe("甲");
    state().redoDiagram();
    state().redoDiagram();
    expect(state()).toMatchObject({ note: { title: "乙" }, stickers: [], source: "ai", generatedFrom: "原文乙", settings: { seed: after.settings.seed } });
  });

  it("同一段原文重新生成时贴纸留在画布上", () => {
    const { stickers } = state();
    state().setResult(note("甲的另一种整理"), null, "local", "原文甲");
    expect(state().stickers).toBe(stickers);
  });

  it("可以只把上一篇的贴纸带到新笔记上，并能再撤销", () => {
    const { stickers } = state();
    state().setResult(note("乙"), null, "local", "原文乙");
    state().bringBackStickers();
    expect(state()).toMatchObject({ note: { title: "乙" }, stickers });
    state().undoDiagram();
    expect(state()).toMatchObject({ note: { title: "乙" }, stickers: [] });
    state().undoDiagram();
    expect(state()).toMatchObject({ note: { title: "甲" }, stickers });
  });

  it("没有动过的示例不进入历史，加过贴纸的示例可以恢复", () => {
    useNoteStore.setState({ note: null, stickers: [], source: null, input: { ...state().input, text: "" } });
    state().setResult(SAMPLE_NOTE, null, "sample");
    state().setResult(note("第一篇"), null, "local", "原文");
    expect(state().diagramUndo).toEqual([]);

    state().setResult(SAMPLE_NOTE, null, "sample");
    state().addSticker("star");
    state().setResult(note("第一篇"), null, "local", "原文");
    expect(state().stickers).toEqual([]);
    state().undoDiagram();
    expect(state()).toMatchObject({ note: SAMPLE_NOTE, source: "sample" });
    expect(state().stickers).toHaveLength(1);
  });

  it("撤销时放弃仍在进行的生成", () => {
    state().setResult(note("乙"), null, "local", "原文乙");
    state().startLoading();
    state().undoDiagram();
    expect(state().status).toBe("idle");
  });
});

describe("贴纸操作可以撤销", () => {
  it("删除、清空、添加、调整层级各占一步", () => {
    const original = state().stickers;
    state().removeSticker("a");
    state().clearStickers();
    expect(state().stickers).toEqual([]);
    state().undoDiagram();
    expect(state().stickers.map((s) => s.id)).toEqual(["b"]);
    state().undoDiagram();
    expect(state().stickers).toEqual(original);

    state().addSticker("star");
    state().undoDiagram();
    expect(state().stickers).toEqual(original);
    expect(state().selectedStickerId).toBeNull();

    state().moveStickerLayer("a", "top");
    expect(state().stickers.map((s) => s.id)).toEqual(["b", "a"]);
    state().undoDiagram();
    expect(state().stickers).toEqual(original);
  });

  it("一次拖动只占一步，两次拖动分开撤销", () => {
    for (let x = 11; x <= 60; x++) state().updateSticker("a", { x }, "sticker-gesture:1");
    for (let y = 21; y <= 70; y++) state().updateSticker("a", { y }, "sticker-gesture:2");
    expect(state().diagramUndo).toHaveLength(2);
    state().undoDiagram();
    expect(positions()).toEqual([[60, 20], [30, 40]]);
    state().undoDiagram();
    expect(positions()).toEqual([[10, 20], [30, 40]]);
  });

  it("没有实际变化的操作不占历史，也不清除重做", () => {
    state().removeSticker("a");
    state().undoDiagram();
    state().updateSticker("a", { x: 10 });
    state().moveStickerLayer("b", "top");
    state().removeSticker("不存在");
    expect(state().diagramUndo).toHaveLength(0);
    expect(state().diagramRedo).toHaveLength(1);
  });

  it("与内容编辑按发生的顺序撤销，只涉及贴纸的步骤不清除内容面板的选中位置", () => {
    state().updateNote((n) => ({ ...n, title: "改标题" }), "title");
    state().updateSticker("a", { x: 99 }, "sticker-gesture:3");
    state().updateNote((n) => ({ ...n, title: "再改标题" }), "title");
    expect(state().diagramUndo).toHaveLength(3);
    const navigation = state().historyNavigation;
    state().undoDiagram();
    expect(state().historyNavigation).toBe(navigation + 1);
    state().undoDiagram();
    expect(state().historyNavigation).toBe(navigation + 1);
    expect(state()).toMatchObject({ note: { title: "改标题" }, stickers: [{ x: 10 }, { x: 30 }] });
  });
});

describe("示例与导入文件替换原文", () => {
  const typed = "自己写的一段笔记";
  const [first, second] = SAMPLE_TEXTS;

  it("可以换回自己的文字与模板，也可以再切换过去", () => {
    state().setInput({ text: typed, template: "meeting-minutes" });
    state().replaceInput({ text: first.text, template: first.template });
    expect(state().input).toMatchObject({ text: first.text, template: first.template });
    state().swapReplacedInput();
    expect(state().input).toMatchObject({ text: typed, template: "meeting-minutes" });
    state().swapReplacedInput();
    expect(state().input.text).toBe(first.text);
  });

  it("连续填入示例或文件时仍留着自己的文字", () => {
    state().setInput({ text: typed });
    state().replaceInput({ text: first.text });
    state().replaceInput({ text: "导入错了的文件" });
    state().replaceInput({ text: "正确的文件" });
    state().replaceInput({ text: second.text });
    state().swapReplacedInput();
    expect(state().input.text).toBe(typed);

    // 来回切换之后再填入，留下的仍是自己的文字
    state().swapReplacedInput();
    state().replaceInput({ text: "又一个文件" });
    state().swapReplacedInput();
    expect(state().input.text).toBe(typed);
    state().replaceInput({ text: first.text });
    state().swapReplacedInput();
    expect(state().input.text).toBe(typed);
  });

  it("原文为空或只是示例时没有可换回的内容，载入另一份文档后清除", () => {
    state().setInput({ text: "  " });
    state().replaceInput({ text: first.text });
    state().replaceInput({ text: second.text });
    expect(state().replacedInput).toBeNull();
    state().setInput({ text: typed });
    state().replaceInput({ text: first.text });
    expect(state().replacedInput).not.toBeNull();
    start();
    expect(state().replacedInput).toBeNull();
  });
});
