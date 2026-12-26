// 误操作不丢内容：重新生成、删除贴纸、填入示例或导入文件之后都能找回；窄屏面板打开即可操作。
import { closeInput, openInput } from "./input.mjs";
import { addDecorSticker } from "./stickers.mjs";

const ready = (page) => page.locator('.note-page[data-render-status="ready"]').waitFor({ timeout: 30_000 });

async function layoutLocally(page, text) {
  await openInput(page);
  await page.locator(".source-text").fill(text);
  await page.locator(".input-sheet").getByRole("button", { name: "不使用 AI，按段落快速排版" }).click();
  await page.locator(".input-sheet").waitFor({ state: "hidden" });
  await ready(page);
}

export async function verifyEditorSafety({ newPage, check, url }) {
  {
    const { page, context } = await newPage();
    await page.goto(url, { waitUntil: "networkidle" });
    await ready(page);
    const title = () => page.locator(".note-title").first().innerText();
    const stickers = page.locator(".sticker");
    const notice = page.locator(".replaced-notice");
    const undo = page.locator(".history-controls").getByRole("button", { name: "撤销", exact: true });
    const redo = page.locator(".history-controls").getByRole("button", { name: "重做", exact: true });

    await layoutLocally(page, "第一篇笔记的标题\n\n这是第一段内容。");
    check("ES-first", "替换未动过的示例时不提示，也没有可撤销的步骤", await notice.count() === 0 && await undo.isDisabled());

    await page.getByRole("tab", { name: "内容", exact: true }).click();
    const titleField = page.locator('[data-content-field="title"] input');
    await titleField.fill("手动改过的标题");
    await titleField.blur();
    await page.getByRole("tab", { name: "贴纸", exact: true }).click();
    await addDecorSticker(page, "胶带夹子", "和纸胶带");
    await addDecorSticker(page, "胶带夹子", "回形针");

    // 键盘删除后撤销；焦点在滑块上时快捷键同样有效
    await page.keyboard.press("Delete");
    const afterDelete = await stickers.count();
    await page.keyboard.press("Control+z");
    const afterUndo = await stickers.count();
    await page.keyboard.press("Control+Shift+z");
    const afterRedo = await stickers.count();
    await undo.click();
    check("ES-sticker-delete", "删除贴纸后可用快捷键或画布按钮撤销与重做", afterDelete === 1 && afterUndo === 2 && afterRedo === 1 && await stickers.count() === 2,
      JSON.stringify({ afterDelete, afterUndo, afterRedo }));

    // 贴纸的初始位置带随机偏移，可能互相重叠：取消选中后拖动最上层的一张
    await page.keyboard.press("Escape");
    const top = stickers.last();
    const place = () => top.evaluate((el) => `${el.style.left},${el.style.top}`);
    const origin = await place();
    const box = await top.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 12 });
    await page.mouse.up();
    const moved = await place();
    await page.keyboard.press("Control+z");
    check("ES-sticker-drag", "一次拖动只占一步撤销", moved !== origin && await place() === origin, `${origin} → ${moved}`);

    await page.getByRole("button", { name: "清空全部贴纸（2）" }).click();
    const cleared = await stickers.count();
    await undo.click();
    check("ES-sticker-clear", "清空全部贴纸后可以撤销", cleared === 0 && await stickers.count() === 2);

    // 换一段原文重新生成
    await layoutLocally(page, "第二篇笔记的标题\n\n完全不同的内容。");
    check("ES-regenerate", "另一段原文生成的笔记不带旧贴纸，并提示上一版可以恢复",
      (await title()).includes("第二篇") && await stickers.count() === 0 && (await notice.innerText()).includes("2 张贴纸"), await notice.innerText());
    await notice.getByRole("button", { name: "恢复上一版" }).click();
    await ready(page);
    check("ES-restore", "恢复上一版时手动修改与贴纸都回来，新写的原文保留",
      await title() === "手动改过的标题" && await stickers.count() === 2 && await notice.count() === 0
        && (await page.locator(".source-text").inputValue()).startsWith("第二篇"), await title());
    await redo.click();
    await ready(page);
    await notice.getByRole("button", { name: "带回贴纸" }).click();
    check("ES-bring-back", "可以只把贴纸带到新笔记上", (await title()).includes("第二篇") && await stickers.count() === 2 && await notice.count() === 0);

    // 同一段原文重新生成时贴纸留在原处
    await openInput(page);
    await page.locator(".input-sheet").getByRole("button", { name: "不使用 AI，按段落快速排版" }).click();
    await ready(page);
    const kept = await stickers.count();
    const text = await notice.innerText();
    await notice.getByRole("button", { name: "关闭提示" }).click();
    check("ES-same-source", "同一段原文重新生成时保留贴纸，提示可以关闭", kept === 2 && !text.includes("贴纸") && await notice.count() === 0, text);

    // 文字输入框里的 Ctrl+Z 仍由浏览器处理，不会撤销整篇笔记
    await page.getByRole("tab", { name: "内容", exact: true }).click();
    const before = await title();
    await titleField.click();
    await page.keyboard.press("End");
    await page.keyboard.type("甲");
    await page.keyboard.press("Control+z");
    check("ES-native-undo", "输入框内的撤销只影响输入的文字", await titleField.inputValue() === before && await stickers.count() === 2, await titleField.inputValue());

    // 示例与导入文件替换原文
    const typed = "自己写的一段还没有生成的笔记";
    await openInput(page);
    await page.locator(".source-text").fill(typed);
    await page.locator(".sample-picker select").selectOption("zh-reading");
    const sample = await page.locator(".source-text").inputValue();
    await page.locator('input[type="file"]').setInputFiles({ name: "导入.txt", mimeType: "text/plain", buffer: Buffer.from("文件里的内容") });
    await page.locator(".input-panel .hint.is-ok").waitFor();
    const imported = await page.locator(".source-text").inputValue();
    await page.getByRole("button", { name: "切换到另一份" }).click();
    const restored = await page.locator(".source-text").inputValue();
    await page.getByRole("button", { name: "切换到另一份" }).click();
    check("ES-source", "填入示例或导入文件后可以换回自己写的原文，也可以再切换过去",
      sample !== typed && imported === "文件里的内容" && restored === typed && await page.locator(".source-text").inputValue() === imported, restored);
    await closeInput(page);
    check("ES-errors", "撤销与恢复流程无脚本错误", page.errors.length === 0, page.errors.join("; "));
    await context.close();
  }

  // 链接形式的按钮与普通按钮文字颜色一致，不显示浏览器默认的链接蓝色
  for (const colorScheme of ["light", "dark"]) {
    const { page, context } = await newPage({ colorScheme });
    await page.goto(url, { waitUntil: "networkidle" });
    const colors = await page.locator(".library-bar").evaluate((bar) => {
      const style = (selector) => getComputedStyle(bar.querySelector(selector));
      return { link: style("a.btn").color, button: style("button.btn").color, underline: style("a.btn").textDecorationLine };
    });
    check(`ES-link-button-${colorScheme}`, "链接按钮的文字颜色与普通按钮一致", colors.link === colors.button && colors.underline === "none", JSON.stringify(colors));
    await context.close();
  }

  // 窄屏：打开面板就能看到控件，保存状态集中在“保存/导出”页，需要处理时出现在每一页
  for (const [locale, width, height] of [["zh-CN", 390, 844], ["zh-CN", 375, 667], ["en-US", 320, 640]]) {
    const { page, context } = await newPage({ locale, viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.goto(url, { waitUntil: "networkidle" });
    await ready(page);
    const offsets = {};
    for (const tab of ["style", "stickers", "content"]) {
      await page.locator(`#mobile-tab-${tab}`).tap();
      await page.locator("#tabpanel-" + tab + " :is(button, select, input)").first().waitFor();
      offsets[tab] = await page.evaluate(() => {
        const panel = document.querySelector(".side-panel");
        const control = panel.querySelector("[role=tabpanel] :is(button, select, input)");
        const offset = Math.round(control.getBoundingClientRect().top - panel.getBoundingClientRect().top);
        // 滚动过的面板切换到另一页时应回到顶部
        panel.scrollTop = panel.scrollHeight;
        return offset;
      });
    }
    const hidden = await page.locator(".draft-bar:visible, .library-bar:visible").count();
    check(`ES-mobile-${width}-panel`, "窄屏打开各页时第一个控件就在面板顶部", hidden === 0 && Object.values(offsets).every((y) => y > 0 && y < 110), JSON.stringify(offsets));

    await page.locator("#mobile-tab-export").tap();
    const saveTop = await page.locator(".library-bar button").first().evaluate((el) => el.getBoundingClientRect().bottom - document.querySelector(".side-panel").getBoundingClientRect().bottom);
    const chrome = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const labels = [...document.querySelectorAll(".mobile-editor-toolbar button span")].map((el) => el.getBoundingClientRect());
      return {
        overlap: rect(".workspace-status").right > rect(".canvas-controls").left,
        overflow: document.documentElement.scrollWidth > innerWidth,
        labelGap: Math.round(Math.min(...labels.slice(1).map((box, i) => box.left - labels[i].right), innerWidth - labels.at(-1).right)),
      };
    });
    check(`ES-mobile-${width}-save`, "“保存/导出”页打开即可看到保存按钮，画布与工具栏的按钮互不重叠",
      saveTop <= 0 && await page.locator(".draft-bar").isVisible() && !chrome.overlap && !chrome.overflow && chrome.labelGap >= 4, JSON.stringify({ saveTop, ...chrome }));
    await context.close();
  }

  {
    const { page, context } = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.goto(url, { waitUntil: "networkidle" });
    await layoutLocally(page, "草稿冲突测试\n\n本标签页的内容。");
    await page.locator('[data-draft-status="saved"]').waitFor({ state: "attached" });
    const other = await context.newPage();
    await other.goto(url, { waitUntil: "networkidle" });
    await layoutLocally(other, "另一个标签页\n\n另一份内容。");
    await other.locator('[data-draft-status="saved"]').waitFor({ state: "attached" });
    await page.locator("#mobile-tab-style").tap();
    const quiet = await page.locator(".draft-bar").isVisible();
    await page.locator(".side-panel .chip, .side-panel button[aria-checked=false], .side-panel input[type=radio]:not(:checked)").first().dispatchEvent("click");
    await page.locator('[data-draft-status="conflict"]').waitFor();
    check("ES-mobile-conflict", "草稿冲突时窄屏的每一页都显示提示与恢复按钮",
      !quiet && await page.locator(".draft-bar").getByRole("button", { name: "恢复最新草稿" }).isVisible());
    await context.close();
  }
}
