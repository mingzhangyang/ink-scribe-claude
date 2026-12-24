import { devices } from "playwright";
import { openInput } from "./input.mjs";

// iPhone / iPad 上“下载图片”改走系统分享面板。无头 Chromium 没有分享面板，这里用设备标识与桩函数
// 验证走了哪条路径；面板中的“存储图像”能否存进“照片”只能在真机上确认。
const READY = '.note-page[data-render-status="ready"]';
const { userAgent, viewport, isMobile, hasTouch } = devices["iPhone 15"];
const IPHONE = { userAgent, viewport, isMobile, hasTouch };
const ANDROID = { ...IPHONE, userAgent: devices["Pixel 7"].userAgent };

/**
 * window.__shareMode：allow 总是成功；strict 只在点击事件的同步阶段成功（相当于渲染后手势已过期）；
 * cancel 用户取消；deny 总是拒绝；broken 其他错误。
 */
function stubShareSheet() {
  window.__shareMode = "strict";
  window.__shares = [];
  let inTap = false;
  window.addEventListener("click", () => { inTap = true; setTimeout(() => { inTap = false; }, 0); }, true);
  Object.defineProperty(navigator, "canShare", { configurable: true, value: (data) => Boolean(data?.files?.length) });
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: async (data) => {
      const mode = window.__shareMode;
      const ok = mode === "allow" || (mode === "strict" && inTap);
      window.__shares.push({ ok, inTap, keys: Object.keys(data), name: data.files[0].name, type: data.files[0].type, size: data.files[0].size });
      if (ok) return;
      if (mode === "cancel") throw new DOMException("Dismissed", "AbortError");
      if (mode === "broken") throw new DOMException("Broken", "DataError");
      throw new DOMException("No tap", "NotAllowedError");
    },
  });
}

function stubIpadAsMac() {
  Object.defineProperty(navigator, "platform", { configurable: true, get: () => "MacIntel" });
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, get: () => 5 });
}

/** 打开页面并返回操作句柄；downloads 与 events 随操作累积，take() 取出并清空。 */
async function open(newPage, target, options, { ipad = false } = {}) {
  const { page, context } = await newPage(options, stubShareSheet);
  if (ipad) await context.addInitScript(stubIpadAsMac);
  const downloads = [];
  const events = [];
  page.on("download", (download) => downloads.push(download.suggestedFilename()));
  await page.route("**/api/creation-events", async (route) => {
    events.push(...route.request().postDataJSON().map((event) => event.name));
    await route.fulfill({ status: 204 });
  });
  await page.goto(target, { waitUntil: "networkidle" });
  await page.locator(READY).waitFor({ timeout: 30_000 });
  const button = page.getByRole("button", { name: "下载图片", exact: true });
  return {
    page, context, button, downloads,
    mode: (mode) => page.evaluate((value) => { window.__shareMode = value; }, mode),
    /** 点击后等到分享面板被调用 shares 次、下载 saved 次，且按钮恢复可用。 */
    async tap(shares, saved = 0) {
      await button.click();
      const deadline = Date.now() + 60_000;
      for (;;) {
        const calls = await page.evaluate(() => window.__shares.length);
        if (calls >= shares && downloads.length >= saved && await button.isEnabled()) break;
        if (Date.now() > deadline) throw new Error(`Expected ${shares} shares and ${saved} downloads, got ${calls} and ${downloads.length}`);
        await page.waitForTimeout(50);
      }
    },
    async take() {
      // 多余的下载事件可能稍晚到达；pagehide 会立即发出排队的统计事件
      await page.waitForTimeout(300);
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await page.waitForTimeout(100);
      const shares = await page.evaluate(() => window.__shares.splice(0));
      return { shares, downloads: downloads.splice(0), events: events.splice(0).filter((name) => /^(share|export)_/.test(name)) };
    },
  };
}

async function openExportPanel(page) {
  await openInput(page);
  await page.locator(".source-text").fill("读完一章后合上书，用自己的话复述。隔几天再复习一次，记得更牢。");
  await page.locator(".input-sheet .btn-link").filter({ hasText: "快速排版" }).click();
  await page.locator(".input-sheet").waitFor({ state: "hidden" });
  await page.locator(READY).waitFor({ timeout: 30_000 });
  await page.locator("#mobile-tab-export").click();
  await page.getByRole("radio", { name: "1x", exact: true }).click();
}

async function verifyEditor({ newPage, check, url }) {
  const ui = await open(newPage, url, IPHONE);
  const status = () => ui.page.locator(".export-status").innerText();
  await openExportPanel(ui.page);

  await ui.tap(1);
  const firstHint = await status();
  await ui.page.getByRole("radio", { name: "JPG（体积小）" }).click();
  const formatHint = await status();
  await ui.tap(2);
  await ui.page.getByRole("radio", { name: "2x", exact: true }).click();
  const scaleHint = await status();
  await ui.tap(3);
  const retry = await ui.take();
  check("SP-ready", "iPhone 上渲染后手势过期时保留图片并提示再点一次",
    retry.shares.length === 3 && retry.shares.every((s) => !s.ok) && firstHint.includes("请再点一次") && retry.downloads.length === 0
    && retry.events.length === 3 && retry.events.every((name) => name === "share_retry_required"), JSON.stringify({ firstHint, ...retry }));
  check("SP-invalidate", "格式或倍率变化后提示改变，旧图片作废并重新渲染",
    formatHint.includes("已改变") && scaleHint.includes("已改变") && retry.shares[0].type === "image/png"
    && retry.shares[1].type === "image/jpeg" && retry.shares[2].size > retry.shares[1].size, JSON.stringify({ formatHint, scaleHint, shares: retry.shares }));

  await ui.tap(1);
  const doneHint = await status();
  const second = await ui.take();
  check("SP-second-tap", "第二次点击在点击事件中同步打开分享面板，只传图片文件",
    second.shares.length === 1 && second.shares[0].ok && second.shares[0].inTap && second.shares[0].keys.join() === "files"
    && second.shares[0].name.endsWith(".jpg") && second.shares[0].type === "image/jpeg" && second.downloads.length === 0
    && doneHint.includes("照片") && second.events.join() === "share_completed", JSON.stringify({ doneHint, ...second }));

  await ui.mode("cancel");
  await ui.tap(1);
  const cancelHint = await status();
  const cancelled = await ui.take();
  check("SP-cancel", "取消分享面板后不下载、不提示已下载，也不记为导出完成",
    cancelled.shares.length === 1 && cancelled.downloads.length === 0 && cancelHint.trim() === "" && cancelled.events.join() === "share_cancelled",
    JSON.stringify({ cancelHint, ...cancelled }));

  await ui.mode("deny");
  await ui.page.getByRole("radio", { name: "1x", exact: true }).click();
  await ui.tap(1);
  await ui.tap(2, 1);
  const deniedHint = await status();
  const denied = await ui.take();
  check("SP-deny", "第二次点击仍被拒绝时退回下载",
    denied.shares.length === 2 && denied.shares[1].inTap && denied.downloads.length === 1 && denied.downloads[0].endsWith(".jpg")
    && deniedHint.includes("图片已下载") && denied.events.join() === "share_retry_required,export_completed", JSON.stringify({ deniedHint, ...denied }));

  await ui.mode("broken");
  await ui.tap(1, 1);
  const broken = await ui.take();
  check("SP-error", "分享面板出现其他错误时直接退回下载", broken.shares.length === 1 && broken.downloads.length === 1 && broken.events.join() === "export_completed", JSON.stringify(broken));
  check("SP-editor-errors", "编辑器分享面板流程无页面错误", ui.page.errors.length === 0, ui.page.errors.join(" | "));
  await ui.context.close();
}

async function verifyAndroid({ newPage, check, url, noteUrl }) {
  const editor = await open(newPage, url, ANDROID);
  await openExportPanel(editor.page);
  await editor.tap(0, 1);
  const fromEditor = await editor.take();
  await editor.context.close();
  const view = await open(newPage, noteUrl, ANDROID);
  await view.tap(0, 1);
  const fromView = await view.take();
  await view.context.close();
  check("SP-android", "安卓即使能分享文件，仍然直接下载",
    fromEditor.shares.length === 0 && fromEditor.downloads.length === 1 && fromEditor.events.join() === "export_completed"
    && fromView.shares.length === 0 && fromView.downloads.length === 1, JSON.stringify({ fromEditor, fromView }));
}

async function verifyView({ newPage, check, noteUrl }) {
  const ui = await open(newPage, noteUrl, IPHONE);
  await ui.tap(1);
  const prompted = await ui.page.locator(".toast").filter({ hasText: "请再点一次" }).waitFor({ timeout: 5_000 }).then(() => true, () => false);
  await ui.tap(2);
  const saved = await ui.take();
  check("SP-view", "查看页提示再点一次，第二次点击同步打开分享面板",
    prompted && saved.shares.length === 2 && !saved.shares[0].ok && saved.shares[1].ok && saved.shares[1].keys.join() === "files"
    && saved.shares[1].type === "image/png" && saved.downloads.length === 0, JSON.stringify({ prompted, ...saved }));
  await ui.mode("cancel");
  await ui.tap(1);
  const cancelled = await ui.take();
  await ui.mode("deny");
  await ui.tap(1, 1);
  const denied = await ui.take();
  check("SP-view-fallback", "查看页取消后不下载；备好的图片仍被拒绝时退回下载",
    cancelled.downloads.length === 0 && denied.shares.length === 1 && denied.downloads.length === 1, JSON.stringify({ cancelled, denied }));
  await ui.context.close();

  const ipad = await open(newPage, noteUrl, { viewport: { width: 1024, height: 1366 }, hasTouch: true, userAgent: devices["Desktop Safari"].userAgent }, { ipad: true });
  await ipad.mode("allow");
  await ipad.tap(1);
  const shared = await ipad.take();
  check("SP-ipad", "把自己报成 Mac 的 iPad 也走分享面板", shared.shares.length === 1 && shared.shares[0].ok && shared.downloads.length === 0, JSON.stringify(shared));
  await ipad.context.close();
}

/** 各设备使用独立的浏览器上下文，互不影响，可以同时运行。 */
export async function verifySaveToPhotos(options) {
  await Promise.all([verifyEditor(options), verifyView(options), verifyAndroid(options)]);
}
