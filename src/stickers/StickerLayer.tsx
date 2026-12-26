import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { PAGE_WIDTH } from "../config/appearance.ts";
import { useT } from "../i18n/index.ts";
import { StickerArt } from "./StickerArt.tsx";
import { STICKER_SIZES, type StickerItem } from "./types.ts";

type Props = {
  stickers: StickerItem[];
  selectedId: string | null;
  interactive: boolean;
  /** 页面在屏幕上的显示缩放比例，用于把指针位移换算回画布坐标。 */
  displayScale: number;
  pageHeight: number;
  naturalness: number;
  seed: number;
  onSelect: (id: string | null) => void;
  /** 同一次拖动或连续微调使用相同的 transactionKey，合并为一步历史。 */
  onChange: (id: string, patch: Partial<StickerItem>, transactionKey?: string) => void;
  onRemove: (id: string) => void;
};

type Gesture = { key: string } & (
  | { kind: "move"; id: string; startX: number; startY: number; originX: number; originY: number }
  | { kind: "rotate"; id: string; cx: number; cy: number; startAngle: number; originRotation: number }
  | { kind: "scale"; id: string; cx: number; cy: number; startDist: number; originScale: number }
);

let gestureCount = 0;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** 贴纸与选框共用的几何样式：x/y 为中心点，先旋转再缩放。 */
function boxStyle(item: StickerItem): CSSProperties {
  const size = STICKER_SIZES[item.type];
  return {
    left: item.x,
    top: item.y,
    width: size.w,
    height: size.h,
    transform: `translate(-50%, -50%) rotate(${item.rotation}deg) scale(${item.scale})`,
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

export function StickerLayer({
  stickers,
  selectedId,
  interactive,
  displayScale,
  pageHeight,
  naturalness,
  seed,
  onSelect,
  onChange,
  onRemove,
}: Props) {
  const gesture = useRef<Gesture | null>(null);

  useEffect(() => {
    if (!interactive || !selectedId) return;
    const onKey = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const item = stickers.find((s) => s.id === selectedId);
      if (!item) return;
      const step = event.shiftKey ? 10 : 2;
      const nudge = `sticker-nudge:${item.id}`;
      switch (event.key) {
        case "Delete":
        case "Backspace":
          onRemove(item.id);
          break;
        case "Escape":
          onSelect(null);
          break;
        case "ArrowLeft":
          onChange(item.id, { x: item.x - step }, nudge);
          break;
        case "ArrowRight":
          onChange(item.id, { x: item.x + step }, nudge);
          break;
        case "ArrowUp":
          onChange(item.id, { y: item.y - step }, nudge);
          break;
        case "ArrowDown":
          onChange(item.id, { y: item.y + step }, nudge);
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [interactive, selectedId, stickers, onChange, onRemove, onSelect]);

  function centerOf(element: HTMLElement): { cx: number; cy: number } {
    const box = element.closest<HTMLElement>(".sticker, .sticker-selection")!.getBoundingClientRect();
    return { cx: box.left + box.width / 2, cy: box.top + box.height / 2 };
  }

  function begin(event: ReactPointerEvent<HTMLElement>, item: StickerItem, kind: Gesture["kind"]) {
    if (!interactive || event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    onSelect(item.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    const key = `sticker-gesture:${++gestureCount}`;
    if (kind === "move") {
      gesture.current = { key, kind, id: item.id, startX: event.clientX, startY: event.clientY, originX: item.x, originY: item.y };
    } else {
      const { cx, cy } = centerOf(event.currentTarget);
      if (kind === "rotate") {
        gesture.current = {
          key,
          kind,
          id: item.id,
          cx,
          cy,
          startAngle: Math.atan2(event.clientY - cy, event.clientX - cx),
          originRotation: item.rotation,
        };
      } else {
        gesture.current = {
          key,
          kind,
          id: item.id,
          cx,
          cy,
          startDist: Math.max(8, Math.hypot(event.clientX - cx, event.clientY - cy)),
          originScale: item.scale,
        };
      }
    }
  }

  function update(event: ReactPointerEvent<HTMLElement>) {
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "move") {
      const dx = (event.clientX - g.startX) / displayScale;
      const dy = (event.clientY - g.startY) / displayScale;
      onChange(g.id, {
        x: Math.round(clamp(g.originX + dx, -40, PAGE_WIDTH + 40)),
        y: Math.round(clamp(g.originY + dy, -40, pageHeight + 40)),
      }, g.key);
    } else if (g.kind === "rotate") {
      const angle = Math.atan2(event.clientY - g.cy, event.clientX - g.cx);
      let rotation = g.originRotation + ((angle - g.startAngle) * 180) / Math.PI;
      if (event.shiftKey) rotation = Math.round(rotation / 15) * 15;
      rotation = ((((rotation + 180) % 360) + 360) % 360) - 180;
      onChange(g.id, { rotation: Math.round(rotation * 10) / 10 }, g.key);
    } else {
      const dist = Math.hypot(event.clientX - g.cx, event.clientY - g.cy);
      onChange(g.id, { scale: Math.round(clamp((g.originScale * dist) / g.startDist, 0.3, 3) * 100) / 100 }, g.key);
    }
  }

  function end(event: ReactPointerEvent<HTMLElement>) {
    if (!gesture.current) return;
    gesture.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  const selectedItem = interactive ? stickers.find((s) => s.id === selectedId) : undefined;
  const t = useT();

  return (
    // 贴纸层位于按笔记语言标注的画布中，但其中的操作提示是界面文案，按界面语言标注
    <div className="sticker-layer" lang={t.htmlLang} aria-label={t.stickers.layer}>
      {stickers.map((item) => {
        const selected = item.id === selectedItem?.id;
        return (
          <div
            key={item.id}
            className={`sticker sticker-${item.type}${item.flip ? " is-flipped" : ""}${selected ? " is-selected" : ""}${interactive ? " is-interactive" : ""}`}
            style={boxStyle(item)}
            role={interactive ? "button" : undefined}
            aria-label={interactive ? t.stickers.itemLabel(t.options.stickers[item.type]) : undefined}
            tabIndex={interactive ? 0 : undefined}
            onFocus={interactive ? () => onSelect(item.id) : undefined}
            onPointerDown={(e) => begin(e, item, "move")}
            onPointerMove={update}
            onPointerUp={end}
            onPointerCancel={end}
          >
            <StickerArt item={item} naturalness={naturalness} seed={seed} />
          </div>
        );
      })}
      {selectedItem ? (
        // 选框与手柄单独渲染在所有贴纸之上，避免被层级更高的贴纸遮挡；导出时被过滤
        <div className="sticker-selection" data-export-ignore="true" style={boxStyle(selectedItem)}>
          <div className="sticker-frame" />
          <span
            className="sticker-handle handle-rotate"
            title={t.stickers.rotateHandle}
            style={{ transform: `translate(-50%, -50%) scale(${1 / (selectedItem.scale * displayScale)})` }}
            onPointerDown={(e) => begin(e, selectedItem, "rotate")}
            onPointerMove={update}
            onPointerUp={end}
            onPointerCancel={end}
          />
          <span
            className="sticker-handle handle-scale"
            title={t.stickers.scaleHandle}
            style={{ transform: `translate(50%, 50%) scale(${1 / (selectedItem.scale * displayScale)})` }}
            onPointerDown={(e) => begin(e, selectedItem, "scale")}
            onPointerMove={update}
            onPointerUp={end}
            onPointerCancel={end}
          />
          <button
            type="button"
            className="sticker-handle handle-delete"
            title={t.stickers.deleteHandle}
            aria-label={t.stickers.deleteLabel}
            style={{ transform: `translate(50%, -50%) scale(${1 / (selectedItem.scale * displayScale)})` }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onRemove(selectedItem.id)}
          >
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}
