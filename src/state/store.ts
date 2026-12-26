import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { browserStorage } from "./browserStorage.ts";
import type { ApiErrorBody, ResponseMeta } from "../../shared/api.ts";
import type { NoteDocument } from "../../shared/document.ts";
import type { DoodleSpec } from "../../shared/doodle.ts";
import type { NoteStructure } from "../../shared/note.ts";
import { DIAGRAM_HISTORY_LIMIT } from "../diagrams/geometry.ts";
import type { Detail, Language, Template } from "../../shared/options.ts";
import type { LibraryLink } from "../library/storage.ts";
import { SAMPLE_NOTE, SAMPLE_NOTE_EN, SAMPLE_TEXTS } from "../samples.ts";
import { newStickerId, type StickerItem, type StickerType } from "../stickers/types.ts";
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "./settings.ts";

export { DEFAULT_SETTINGS, type Settings };

export type InputState = {
  text: string;
  template: Template;
  language: Language;
  detail: Detail;
};

export type RequestError = ApiErrorBody["error"] | { code: "NETWORK_ERROR" | "CLIENT_TIMEOUT"; message: string; requestId?: string };

/** 重新生成会整体换掉的部分；撤销时连同内容与贴纸一起恢复。 */
type Work = {
  meta: ResponseMeta | null;
  source: State["source"];
  generatedFrom: string;
  aiDoodle: DoodleSpec | null;
  seed: number;
  libraryLink: LibraryLink | null;
};

/** 一步历史：改动之前的内容与贴纸。`work` 只在换成新生成的笔记时记录。 */
export type HistoryEntry = { note: NoteStructure; stickers: StickerItem[]; work?: Work };

type State = {
  input: InputState;
  /** 被示例或导入文件替换掉的原文，可随时换回；`filled` 是最近一次填入的文字，用来分辨哪一份是用户自己的。 */
  replacedInput: { text: string; template: Template; filled: string } | null;
  note: NoteStructure | null;
  meta: ResponseMeta | null;
  source: "ai" | "local" | "sample" | "shared" | null;
  status: "idle" | "loading" | "error";
  error: RequestError | null;
  settings: Settings;
  stickers: StickerItem[];
  selectedStickerId: string | null;
  aiDoodle: DoodleSpec | null;
  /** 每次生成或载入一条新笔记时递增，用于丢弃针对旧笔记的异步结果（如 AI 插图）。 */
  noteSerial: number;
  /** Shared bounded content/diagram/sticker snapshots, never persisted or shared between loaded documents. */
  diagramUndo: HistoryEntry[];
  diagramRedo: HistoryEntry[];
  /** Coalesces one field focus session, diagram gesture or sticker gesture into one undo step. */
  diagramTransaction: string | null;
  /** Invalidates positional notebook selections when history navigates. Native blocks have stable IDs. */
  historyNavigation: number;
  /** 每次换成另一份文档（恢复草稿、打开笔记库条目、载入已发布笔记）时递增；重新生成笔记不算。 */
  documentSerial: number;
  /** 当前编辑内容对应的本机笔记库条目；为空时“保存到笔记库”会新建一条。 */
  libraryLink: LibraryLink | null;
  /** 生成当前笔记时提交的原文。原文在生成期间和之后仍可编辑，所以判断笔记来自哪段原文时不能用 input.text。 */
  generatedFrom: string;

  setLibraryLink: (link: LibraryLink | null) => void;
  /** 整体替换编辑内容（恢复草稿、打开笔记库条目），并清除请求状态。 */
  loadDocument: (document: NoteDocument, link: LibraryLink | null) => void;
  setInput: (patch: Partial<InputState>) => void;
  /** 用示例或导入的文件替换原文；用户自己的文字留在 replacedInput 中。 */
  replaceInput: (patch: Partial<InputState> & { text: string }) => void;
  /** 与被替换的原文对调，因此可以来回切换。 */
  swapReplacedInput: () => void;
  setSettings: (patch: Partial<Settings>) => void;
  resetSettings: () => void;
  startLoading: () => void;
  /**
   * `from` 是生成时提交的原文，默认为当前原文。换掉的笔记记入历史；由另一段原文生成的是另一篇笔记，贴纸不带过去。
   */
  setResult: (note: NoteStructure, meta: ResponseMeta | null, source: "ai" | "local" | "sample", from?: string) => void;
  /** 把已发布的笔记（含外观与贴纸）载入编辑器。 */
  loadShared: (input: { note: NoteStructure; settings: Settings; stickers: StickerItem[]; doodle: DoodleSpec | null }) => void;
  setError: (error: RequestError) => void;
  clearError: () => void;
  /** Commit a content edit, optionally grouping repeated input events. */
  updateNote: (updater: (note: NoteStructure) => NoteStructure, transactionKey?: string) => void;
  /** Compatibility entry point for diagram inspectors; uses the same content history. */
  updateDiagram: (updater: (note: NoteStructure) => NoteStructure, transactionKey?: string) => void;
  endDiagramTransaction: () => void;
  undoDiagram: () => void;
  redoDiagram: () => void;
  setAiDoodle: (spec: DoodleSpec | null) => void;

  addSticker: (type: StickerType, options?: { variant?: string; doodle?: DoodleSpec; x?: number; y?: number }) => void;
  /** 相同 transactionKey 的连续改动（一次拖动、连续微调）合并为一步历史。 */
  updateSticker: (id: string, patch: Partial<StickerItem>, transactionKey?: string) => void;
  removeSticker: (id: string) => void;
  selectSticker: (id: string | null) => void;
  moveStickerLayer: (id: string, direction: "up" | "down" | "top" | "bottom") => void;
  clearStickers: () => void;
  /** 把刚换掉的那篇笔记的贴纸带到新笔记上。 */
  bringBackStickers: () => void;
};

/** 记下改动之前的内容与贴纸；同一个 transactionKey 的后续改动不再新增一步。 */
function recordStep(s: State, transactionKey?: string): Pick<State, "diagramUndo" | "diagramRedo" | "diagramTransaction"> {
  const continued = !!transactionKey && s.diagramTransaction === transactionKey;
  return {
    diagramUndo: continued || !s.note ? s.diagramUndo : [...s.diagramUndo, { note: s.note, stickers: s.stickers }].slice(-DIAGRAM_HISTORY_LIMIT),
    diagramRedo: [],
    diagramTransaction: transactionKey ?? null,
  };
}

function workOf(s: State): Work {
  return { meta: s.meta, source: s.source, generatedFrom: s.generatedFrom, aiDoodle: s.aiDoodle, seed: s.settings.seed, libraryLink: s.libraryLink };
}

/** 应用自带、用户还没有动过的示例，换掉它不会丢失任何东西。 */
function isPristineSample(s: State): boolean {
  return s.source === "sample" && (s.note === SAMPLE_NOTE || s.note === SAMPLE_NOTE_EN) && s.stickers.length === 0 && !s.aiDoodle;
}

/** 在历史中前进或后退一步，并把当前状态记到另一侧。 */
function travel(s: State, from: "diagramUndo" | "diagramRedo", to: "diagramUndo" | "diagramRedo"): Partial<State> {
  const entry = s[from][s[from].length - 1];
  if (!s.note || !entry) return {};
  const { note, stickers, work } = entry;
  const here: HistoryEntry = { note: s.note, stickers: s.stickers, ...(work ? { work: workOf(s) } : {}) };
  const step: Partial<State> = {
    note,
    stickers,
    [from]: s[from].slice(0, -1),
    [to]: [...s[to], here].slice(-DIAGRAM_HISTORY_LIMIT),
    diagramTransaction: null,
    // A sticker-only step leaves positional content selections valid.
    historyNavigation: s.historyNavigation + (note === s.note ? 0 : 1),
    selectedStickerId: stickers.some((st) => st.id === s.selectedStickerId) ? s.selectedStickerId : null,
  };
  if (!work) return step;
  const { seed, libraryLink, ...rest } = work;
  // 同一段原文的不同版本共用笔记库条目，保留当前链接（期间可能已保存出新的修订号）；
  // 否则是换回另一篇笔记，等同于载入另一份文档
  const sameSource = work.generatedFrom === s.generatedFrom;
  return {
    ...step,
    ...rest,
    settings: { ...s.settings, seed },
    libraryLink: sameSource ? s.libraryLink : libraryLink,
    documentSerial: s.documentSerial + (sameSource ? 0 : 1),
    noteSerial: s.noteSerial + 1,
    status: "idle",
    error: null,
  };
}

export const useNoteStore = create<State>()(
  persist(
    (set, get) => ({
      input: { text: "", template: "general", language: "auto", detail: "standard" },
      replacedInput: null,
      note: null,
      meta: null,
      source: null,
      status: "idle",
      error: null,
      settings: DEFAULT_SETTINGS,
      stickers: [],
      selectedStickerId: null,
      aiDoodle: null,
      noteSerial: 0,
      diagramUndo: [],
      diagramRedo: [],
      diagramTransaction: null,
      historyNavigation: 0,
      documentSerial: 0,
      libraryLink: null,
      generatedFrom: "",

      setLibraryLink: (link) => set({ libraryLink: link }),
      loadDocument: (document, link) =>
        set((s) => ({ ...document, libraryLink: link, generatedFrom: document.generatedFrom ?? document.input.text, replacedInput: null, meta: null, status: "idle", error: null,
          selectedStickerId: null, noteSerial: s.noteSerial + 1, documentSerial: s.documentSerial + 1,
          diagramUndo: [], diagramRedo: [], diagramTransaction: null })),
      setInput: (patch) => set((s) => ({ input: { ...s.input, ...patch } })),
      replaceInput: (patch) =>
        set((s) => {
          const { text, template } = s.input;
          // 示例和上一次填入后没有改过的文字不是用户写的，不能顶掉已经留存的原文
          const own = !!text.trim() && text !== patch.text && text !== s.replacedInput?.filled && !SAMPLE_TEXTS.some((sample) => sample.text === text);
          return {
            input: { ...s.input, ...patch },
            replacedInput: own ? { text, template, filled: patch.text } : s.replacedInput && { ...s.replacedInput, filled: patch.text },
          };
        }),
      swapReplacedInput: () =>
        set((s) => {
          if (!s.replacedInput) return {};
          const { text, template } = s.replacedInput;
          return {
            input: { ...s.input, text, template },
            replacedInput: s.input.text.trim() ? { ...s.replacedInput, text: s.input.text, template: s.input.template } : null,
          };
        }),
      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      resetSettings: () => set((s) => ({ settings: s.note?.editorialDocument ? { ...DEFAULT_SETTINGS, layout: "editorial" } : DEFAULT_SETTINGS })),
      startLoading: () => set({ status: "loading", error: null }),
      setResult: (note, meta, source, from) =>
        set((s) => {
          const generatedFrom = from ?? s.input.text;
          // 切换界面语言只是换一份示例，沿用已添加的贴纸
          const sameWork = source === "sample" || (s.source !== "sample" && s.generatedFrom === generatedFrom);
          const undoable = source !== "sample" && !isPristineSample(s);
          return {
            note,
            meta,
            source,
            generatedFrom,
            status: "idle",
            error: null,
            aiDoodle: null,
            noteSerial: s.noteSerial + 1,
            diagramUndo: undoable && s.note
              ? [...s.diagramUndo, { note: s.note, stickers: s.stickers, work: workOf(s) }].slice(-DIAGRAM_HISTORY_LIMIT)
              : [],
            diagramRedo: [],
            diagramTransaction: null,
            stickers: sameWork ? s.stickers : [],
            selectedStickerId: null,
            settings: { ...s.settings, seed: Math.floor(Math.random() * 100_000) },
          };
        }),
      loadShared: ({ note, settings, stickers, doodle }) =>
        set((s) => ({
          // A published note has no source text; never carry an unrelated editor input into it.
          input: { ...s.input, text: "" },
          replacedInput: null,
          note,
          settings,
          stickers,
          aiDoodle: doodle,
          noteSerial: s.noteSerial + 1,
          documentSerial: s.documentSerial + 1,
          diagramUndo: [], diagramRedo: [], diagramTransaction: null,
          meta: null,
          source: "shared",
          // 已发布的笔记不是由当前原文生成的
          generatedFrom: "",
          libraryLink: null,
          status: "idle",
          error: null,
          selectedStickerId: null,
        })),
      setError: (error) => set({ status: "error", error }),
      clearError: () => set({ status: "idle", error: null }),
      updateNote: (updater, transactionKey) => set((s) => {
        if (!s.note) return {};
        const next = updater(s.note);
        if (next === s.note || JSON.stringify(next) === JSON.stringify(s.note)) return {};
        // Explicit conversion changes the editing contract, not the visual
        // layout. Retain the confirmed conversion as a history boundary.
        if (!!next.editorialDocument !== !!s.note.editorialDocument)
          return { note: next, diagramUndo: [], diagramRedo: [], diagramTransaction: null };
        return { note: next, ...recordStep(s, transactionKey) };
      }),
      updateDiagram: (updater, transactionKey) => get().updateNote(updater, transactionKey),
      endDiagramTransaction: () => set((s) =>
        s.diagramTransaction === null ? {} : { diagramTransaction: null }),
      undoDiagram: () => set((s) => travel(s, "diagramUndo", "diagramRedo")),
      redoDiagram: () => set((s) => travel(s, "diagramRedo", "diagramUndo")),
      setAiDoodle: (spec) =>
        set((s) => ({ aiDoodle: spec, settings: { ...s.settings, doodleMode: spec ? "ai" : s.settings.doodleMode } })),

      addSticker: (type, options = {}) =>
        set((s) => {
          const sticker: StickerItem = {
            id: newStickerId(),
            type,
            x: options.x ?? 420 + Math.round((Math.random() - 0.5) * 160),
            y: options.y ?? 420 + Math.round((Math.random() - 0.5) * 160),
            rotation: Math.round((Math.random() - 0.5) * 20),
            scale: 1,
            ...(options.variant ? { variant: options.variant } : {}),
            ...(options.doodle ? { doodle: options.doodle } : {}),
          };
          return { ...recordStep(s), stickers: [...s.stickers, sticker], selectedStickerId: sticker.id };
        }),
      updateSticker: (id, patch, transactionKey) =>
        set((s) => {
          const current = s.stickers.find((st) => st.id === id);
          if (!current || (Object.keys(patch) as Array<keyof StickerItem>).every((key) => current[key] === patch[key])) return {};
          return { ...recordStep(s, transactionKey), stickers: s.stickers.map((st) => (st === current ? { ...st, ...patch } : st)) };
        }),
      removeSticker: (id) =>
        set((s) => {
          if (!s.stickers.some((st) => st.id === id)) return {};
          return {
            ...recordStep(s),
            stickers: s.stickers.filter((st) => st.id !== id),
            selectedStickerId: s.selectedStickerId === id ? null : s.selectedStickerId,
          };
        }),
      selectSticker: (id) => set({ selectedStickerId: id }),
      moveStickerLayer: (id, direction) =>
        set((s) => {
          const index = s.stickers.findIndex((st) => st.id === id);
          if (index < 0) return {};
          const list = [...s.stickers];
          const [item] = list.splice(index, 1);
          const target =
            direction === "top"
              ? list.length
              : direction === "bottom"
                ? 0
                : direction === "up"
                  ? Math.min(list.length, index + 1)
                  : Math.max(0, index - 1);
          if (target === index) return {};
          list.splice(target, 0, item);
          return { ...recordStep(s), stickers: list };
        }),
      clearStickers: () => set((s) => (s.stickers.length === 0 ? {} : { ...recordStep(s), stickers: [], selectedStickerId: null })),
      bringBackStickers: () =>
        set((s) => {
          const replaced = s.diagramUndo[s.diagramUndo.length - 1];
          return replaced?.work && s.stickers.length === 0 && replaced.stickers.length > 0 ? { ...recordStep(s), stickers: replaced.stickers } : {};
        }),
    }),
    {
      name: "ink-scribe:v1",
      storage: createJSONStorage(browserStorage),
      // 外观偏好单独保存；完整文档由 drafts/controller 通过 IndexedDB 事务保存。
      partialize: (state) => ({ settings: state.settings }),
      merge: (persisted, current) => ({
        ...current,
        settings: sanitizeSettings((persisted as { settings?: unknown } | undefined)?.settings),
      }),
    },
  ),
);

/** 当前编辑内容中需要保存的部分（不含请求状态与选中状态）。 */
export function currentDocument(): NoteDocument {
  const { input, note, settings, stickers, aiDoodle, source, generatedFrom } = useNoteStore.getState();
  return { input, note, settings, stickers, aiDoodle, source, generatedFrom };
}
