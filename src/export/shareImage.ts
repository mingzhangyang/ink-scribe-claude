import { downloadBlob } from "./exportImage.ts";

/** 生成图片时的状态：任一项变化后，之前生成的图片就不再对应当前内容。 */
export type Snapshot = readonly unknown[];
export type PreparedImage = { snapshot: Snapshot; file: File; scale: number };

export function matchesSnapshot(a: Snapshot, b: Snapshot): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function canShareFile(file: File): boolean {
  return typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
}

/** needs-tap：渲染耗时较长时点击手势已过期，浏览器拒绝打开分享面板，再点一次即可。 */
export type ShareSheetResult = "shared" | "cancelled" | "needs-tap" | "failed";

/** 在第一个 await 之前就调用 share()，因此可以在点击事件中同步打开分享面板。 */
export async function openShareSheet(data: ShareData): Promise<ShareSheetResult> {
  try {
    await navigator.share(data);
    return "shared";
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "AbortError") return "cancelled";
    return name === "NotAllowedError" ? "needs-tap" : "failed";
  }
}

/** iPhone 与 iPad；iPadOS 默认把自己报成 Mac，靠触点数区分。 */
function isAppleMobile(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export type SaveImageResult = "downloaded" | "shared" | "cancelled" | "needs-tap";

/**
 * 把图片存到用户预期的位置。iOS 会把 <a download> 的图片放进“文件”，只有系统分享面板的
 * “存储图像”才会存进“照片”，所以 iPhone / iPad 改走分享面板，其他设备直接下载。
 *
 * freshGesture 表示图片早已备好、本次在点击事件中同步调用：这时仍被拒绝就不再要求重试，改为下载。
 */
export async function saveImage(file: File, freshGesture: boolean): Promise<SaveImageResult> {
  if (isAppleMobile() && canShareFile(file)) {
    // 只传图片：带上标题或文字时，面板可能不再提供“存储图像”
    const result = await openShareSheet({ files: [file] });
    if (result === "shared" || result === "cancelled") return result;
    if (result === "needs-tap" && !freshGesture) return result;
  }
  downloadBlob(file, file.name);
  return "downloaded";
}
