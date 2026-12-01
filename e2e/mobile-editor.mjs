// Browser geometry regression; visualViewport events simulate a soft keyboard.
export async function verifyMobileEditor({ newPage, check, url }) {
  const { page, context } = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  try {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.locator('.note-page[data-render-status="ready"]').waitFor({ timeout: 30_000 });
    const style = page.locator("#mobile-tab-style");
    const content = page.locator("#mobile-tab-content");
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await content.tap();
    const title = page.locator('.content-editor [data-content-field="title"] input');
    await title.focus();
    const keyboardGeometry = () => page.evaluate(() => {
      const rect = sel => document.querySelector(sel).getBoundingClientRect();
      const app = rect(".app"), toolbar = rect(".mobile-editor-toolbar"), panel = rect(".side-panel");
      const preview = rect(".viewport"), field = document.activeElement.getBoundingClientRect();
      const visual = window.visualViewport;
      return { active: document.querySelector(".app").hasAttribute("data-editor-keyboard"),
        top: app.top, bottom: toolbar.bottom, visibleTop: visual.offsetTop, visibleBottom: visual.offsetTop + visual.height,
        preview: preview.height, panel: panel.height, fieldVisible: field.top >= panel.top - 1 && field.bottom <= panel.bottom + 1,
        zoomVisible: getComputedStyle(document.querySelector(".zoom-controls")).display !== "none" };
    });
    await page.evaluate(() => {
      const vv = window.visualViewport;
      Object.defineProperty(vv, "height", { configurable: true, value: 514 });
      vv.dispatchEvent(new Event("resize"));
    });
    await settle();
    const open = await keyboardGeometry();
    await page.evaluate(() => {
      const vv = window.visualViewport;
      Object.defineProperty(vv, "offsetTop", { configurable: true, value: 30 });
      vv.dispatchEvent(new Event("scroll"));
    });
    await settle();
    const panned = await keyboardGeometry();
    const safe = g => g.active && Math.abs(g.top - g.visibleTop) <= 1 && g.bottom <= g.visibleBottom + 1 && g.preview > 30 && g.panel > 100 && g.fieldVisible && !g.zoomVisible;
    check("ME-keyboard", "模拟软键盘与视口平移：预览、字段和底栏保持可见", safe(open) && safe(panned), JSON.stringify({ open, panned }));
    await page.evaluate(() => {
      document.activeElement.blur();
      const vv = window.visualViewport;
      delete vv.height;
      delete vv.offsetTop;
      vv.dispatchEvent(new Event("resize"));
    });
    await settle();
    const closed = await keyboardGeometry();
    check("ME-keyboard-close", "收起键盘恢复布局和画布控件", !closed.active && closed.zoomVisible && Math.abs(closed.bottom - closed.visibleBottom) <= 2, JSON.stringify(closed));
    await style.tap();
    const size = page.locator(".field").filter({ hasText: "页面尺寸" }).locator("select");
    const fixed = await size.locator("option").evaluateAll(options => options.find(o => o.value !== "long" && !o.disabled)?.value);
    for (const mode of ["long", fixed]) {
      if (!mode) throw new Error("No fixed page size available");
      if (await style.getAttribute("aria-expanded") !== "true") await style.tap();
      await size.selectOption(mode);
      await page.locator('.note-page[data-render-status="ready"]').waitFor({ timeout: 30_000 });
      // Explicit zoom makes both artwork types taller than either viewport.
      for (let i = 0; i < 18; i++) await page.getByRole("button", { name: "放大", exact: true }).tap();
      for (const panelOpen of [true, false]) {
        if ((await style.getAttribute("aria-expanded") === "true") !== panelOpen) await style.tap();
        await settle();
        const geometry = await page.evaluate(() => {
          const viewport = document.querySelector(".viewport"), frame = document.querySelector(".page-frame");
          viewport.scrollTop = 0;
          viewport.scrollLeft = 0;
          const top = frame.getBoundingClientRect().top - document.querySelector(".zoom-controls").getBoundingClientRect().bottom;
          viewport.scrollTop = viewport.scrollHeight;
          viewport.scrollLeft = viewport.scrollWidth;
          const bottom = document.querySelector(".share-anchor").getBoundingClientRect().top - frame.getBoundingClientRect().bottom;
          return { top, bottom, scrollable: viewport.scrollHeight > viewport.clientHeight };
        });
        check(`ME-clearance-${mode}-${panelOpen}`, "画布两端均可滚出浮动控件遮挡范围", geometry.scrollable && geometry.top >= -1 && geometry.bottom >= -1, JSON.stringify(geometry));
        await page.locator(".zoom-value").tap();
        await settle();
        if (mode !== "long") {
          const fit = await page.evaluate(() => {
            const v = document.querySelector(".viewport"), frame = document.querySelector(".page-frame");
            const css = getComputedStyle(v);
            return { actual: frame.getBoundingClientRect().height, available: v.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) };
          });
          check(`ME-fit-${panelOpen}`, "固定尺寸适配扣除真实上下留白", fit.actual <= fit.available + 2, JSON.stringify(fit));
        }
        // Restore explicit zoom for the next panel-state clearance check.
        if (panelOpen) for (let i = 0; i < 18; i++) await page.getByRole("button", { name: "放大", exact: true }).tap();
      }
    }
    check("ME-errors", "移动编辑流程无脚本错误", page.errors.length === 0, page.errors.join("; "));
  } finally {
    await context.close();
  }
}
