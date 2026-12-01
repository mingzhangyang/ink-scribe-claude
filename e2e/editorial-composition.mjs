// Real browser generation flow with a deterministic, source-grounded response.
import { readFile } from "node:fs/promises";

export async function verifyEditorialComposition({ newPage, check, url, outputDir, openInput, waitForNoteReady, pngSize }) {
  const { page, context } = await newPage();
  const note = {
    title: "知识的视觉表达", titleAccent: "视觉",
    cues: [], summary: "以原文为依据。",
    sections: [
      { content: "先明确核心观点。\n\n用完整正文解释观点。", highlights: [], presentation: "intro" },
      { heading: "四步方法", content: "1. 阅读：理解原文。\n2. 整理：归纳要点。\n3. 核对：检查事实。\n4. 导出：保存海报。", highlights: [], presentation: "steps" },
      { heading: "明确数据", content: "参与者：12\n完成率：90%\n用时：4天", highlights: [], presentation: "metrics" },
      { heading: "两种形式", content: "笔记：保留文字。\n海报：组织视觉层次。", highlights: [], presentation: "comparison" },
      { content: "以原文为依据。", highlights: [], presentation: "quote" },
    ],
    doodleTheme: "book",
  };
  const source = note.sections.map((section) => section.content).join("\n\n");
  let sent;
  try {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.route("**/api/structure", async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ json: { note, meta: { requestId: "editorial-e3", model: `editorial-e3-${sent.style}`, latencyMs: 1, attempts: 1, warnings: [] } } });
    });
    await openInput(page);
    const input = page.locator(".input-panel");
    const toggle = input.locator(".options-toggle");
    if (await input.locator(".options-fields").isHidden()) await toggle.click();
    await input.getByLabel("版式", { exact: true }).selectOption("minimal");
    await input.locator(".source-text").fill(source);
    await input.getByRole("button", { name: "转化为手写笔记", exact: true }).click();
    await page.locator('[data-semantic-module="metrics"]').waitFor({ timeout: 30000 });
    await waitForNoteReady(page);
    check("U4-client-generation", "普通笔记实际生成链路保留语义标注", sent?.style === "minimal" && await page.locator('[data-semantic-module="steps"]').count() === 1);
    await openInput(page);
    if (await input.locator(".options-fields").isHidden()) await toggle.click();
    await input.getByLabel("版式", { exact: true }).selectOption("editorial");
    await input.locator(".source-text").fill(source);
    await input.getByRole("button", { name: "生成杂志海报", exact: true }).click();
    // The previous minimal note can already render metrics after changing layout.
    // Wait for the new generation's committed metadata, not the old canvas.
    await page.locator('.workspace-status .badge-ai[title*="editorial-e3-editorial"]').waitFor({ timeout: 30000 });
    await page.locator('[data-editorial-block="metrics"]').waitFor({ timeout: 30000 });
    await waitForNoteReady(page);
    const canvas = page.locator(".note-page");
    const result = await canvas.evaluate((el) => ({
      types: [...el.querySelectorAll("[data-editorial-block]")].map((block) => block.dataset.editorialBlock),
      steps: el.querySelectorAll(".editorial-steps .editorial-card").length,
      values: [...el.querySelectorAll(".editorial-metric-value")].map((value) => value.textContent),
      accent: el.querySelector(".editorial-title .editorial-emphasis")?.textContent,
      text: el.textContent,
    }));
    check("E3-generate", "生成窗口选择杂志海报并渲染混合模块", sent?.style === "editorial" && sent?.text === source &&
      ["columns", "steps", "metrics", "comparison", "quote"].every((type) => result.types.includes(type)) &&
      result.steps === 4 && result.accent === "视觉" &&
      result.values.join("|") === "12|90%|4天" && result.text.includes("保存海报。"), JSON.stringify(result));
    // U3: switch layouts without regeneration or changing the canonical content.
    const styleTab = page.getByRole("tab", { name: "样式", exact: true });
    const layoutRadio = (name) => page.getByRole("radio", { name });
    for (const [name, comparison] of [[/混合康奈尔/, false], [/经典康奈尔/, false], [/自由手账/, true], [/简约手札/, true]]) {
      await styleTab.click();
      await layoutRadio(name).click();
      await waitForNoteReady(page);
      const view = await canvas.evaluate(el => ({
        modules: [...el.querySelectorAll("[data-semantic-module]")].map(node => node.dataset.semanticModule),
        title: el.querySelector("[data-title-text] mark")?.textContent,
        text: el.textContent,
      }));
      check("U3-layout-" + name.source, "共享语义模块并保留不兼容段落", view.modules.includes("metrics") && view.modules.includes("steps") &&
        view.modules.includes("comparison") === comparison && !view.modules.includes("intro") &&
        view.title === "视觉" && view.text.includes("用完整正文解释观点。") && view.text.includes("90%"), JSON.stringify(view));
    }
    // Editing the original metric text clears its role, but must not unmount
    // the focused textarea; the whole edit remains one U2 undo session.
    await page.getByRole("tab", { name: "内容", exact: true }).click();
    const u3Metric = page.getByLabel("段落 3 正文", { exact: true });
    await u3Metric.fill("参与者：12\\n完成率：91%");
    await u3Metric.press("End");
    await u3Metric.pressSequentially(" test");
    check("U3-raw-edit", "原始正文修改后保持焦点并降级为普通段落",
      await u3Metric.inputValue() === "参与者：12\\n完成率：91% test" &&
      await u3Metric.evaluate(el => document.activeElement === el) &&
      await canvas.locator('[data-semantic-module="metrics"]').count() === 0);
    await page.locator(".content-history").getByRole("button", { name: "撤销", exact: true }).click();
    await waitForNoteReady(page);
    check("U3-undo", "撤销恢复原有数字模块与原文", await canvas.locator('[data-semantic-module="metrics"]').count() === 1 &&
      await u3Metric.inputValue() === note.sections[2].content);
    await page.getByRole("tab", { name: "导出" }).click();
    const [notebookDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.getByRole("button", { name: "下载图片", exact: true }).click(),
    ]);
    const notebookFile = outputDir + "/u3-notebook.png";
    await notebookDownload.saveAs(notebookFile);
    check("U3-export", "共享语义模块的普通笔记可导出", pngSize(notebookFile).sig === "PNG");
    await styleTab.click();
    await layoutRadio(/杂志海报/).click();
    await waitForNoteReady(page);
    check("U3-restore", "切回海报恢复原始模块且无需再次生成", await canvas.locator('[data-editorial-block="columns"]').count() === 1 &&
      await canvas.locator('[data-editorial-block="comparison"]').count() === 1);
    await page.getByRole("tab", { name: "导出" }).click();
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.getByRole("button", { name: "下载图片", exact: true }).click(),
    ]);
    const file = outputDir + "/editorial-e3.png";
    await download.saveAs(file);
    const dimensions = pngSize(file);
    check("E3-export", "混合模块可导出 PNG", dimensions.sig === "PNG" && dimensions.w > 0 && dimensions.h > 0, JSON.stringify(dimensions));
    await page.getByRole("tab", { name: "内容" }).click();
    const body = page.locator(".content-editor textarea");
    // Find by current value, rather than a locale-specific section index.
    const metricIndex = await body.evaluateAll((nodes) => nodes.findIndex((node) => node.value.includes("完成率：90%")));
    if (metricIndex < 0) throw Error("Metric section missing from editable text");
    await body.nth(metricIndex).fill("参与者：12\n完成率：91%\n用时：4天");
    await canvas.locator('[data-editorial-block="metrics"]').waitFor({ state: "detached" });
    await waitForNoteReady(page);
    check("E3-edit", "修改指标正文后恢复普通段落，保留修改内容",
      (await canvas.innerText()).includes("完成率：91%") && await canvas.locator('[data-editorial-block="steps"]').count() === 1);
    // E4 manual module authoring continues from the same AI-generated note.
    await page.getByLabel("模块 3 类型", { exact: true }).selectOption("metrics");
    await page.getByRole("button", { name: "编辑模块 3", exact: true }).click();
    const metricEditor = page.locator('[data-module-section="2"]');
    await metricEditor.getByLabel("第 2 项正文或数值", { exact: true }).fill("92%");
    await metricEditor.getByRole("button", { name: "应用模块 3", exact: true }).click();
    await waitForNoteReady(page);
    check("E4-metric", "结构化编辑指标后保留指标卡", await canvas.locator(".editorial-metric-value").allTextContents().then((values) => values.includes("92%")));

    await page.getByLabel("模块 1 类型", { exact: true }).selectOption("columns-2-1");
    await waitForNoteReady(page);
    check("E4-ratio", "即时切换双栏比例", await canvas.locator(".editorial-ratio-2-1").count() === 1);

    await page.getByLabel("模块 4 类型", { exact: true }).selectOption("card-grid");
    await page.getByLabel("模块 4 卡片列数", { exact: true }).selectOption("3");
    await waitForNoteReady(page);
    check("E4-card-columns", "卡片列数可单独控制", await canvas.locator('[data-editorial-id="legacy-paragraph-3"] .editorial-grid-3').count() === 1);

    await page.getByRole("button", { name: "编辑模块 4", exact: true }).click();
    const cardsEditor = page.locator('[data-module-section="3"]');
    await cardsEditor.getByLabel("第 1 项正文或数值", { exact: true }).fill("不应保存的修改");
    await cardsEditor.getByRole("button", { name: "取消编辑", exact: true }).click();
    check("E4-cancel", "取消结构化编辑不会写入正文", !(await canvas.innerText()).includes("不应保存的修改"));

    await page.getByRole("button", { name: "在模块 1 后插入", exact: true }).click();
    await page.getByLabel("段落 2 正文", { exact: true }).fill("新增的核心观点。");
    await page.getByLabel("模块 2 类型", { exact: true }).selectOption("callout");
    await waitForNoteReady(page);
    check("E4-insert", "在任意模块后插入新模块", (await canvas.locator('[data-editorial-id="legacy-paragraph-1"]').innerText()).includes("新增的核心观点。"));
    await page.locator(".section-editor").nth(1).getByRole("button", { name: "上移段落", exact: true }).click();
    await waitForNoteReady(page);
    check("E4-move", "模块移动后内容及类型仍在一起", (await canvas.locator('[data-editorial-id="legacy-paragraph-0"]').innerText()).includes("新增的核心观点。"));
    await page.getByRole("button", { name: "删除段落 1", exact: true }).click();
    await page.getByRole("button", { name: "确认删除模块 1", exact: true }).click();
    await waitForNoteReady(page);
    check("E4-remove", "确认删除模块后保留其他模块", !(await canvas.innerText()).includes("新增的核心观点。") &&
      await canvas.locator('[data-editorial-block="steps"]').count() === 1);

    await page.getByLabel("标题强调文字", { exact: true }).fill("知识");
    await page.getByRole("button", { name: "应用标题强调", exact: true }).click();
    await waitForNoteReady(page);
    check("E4-accent", "可修改标题强调片段", await canvas.locator(".editorial-title .editorial-emphasis").textContent() === "知识");

    await page.getByRole("tab", { name: "导出" }).click();
    const [editedDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.getByRole("button", { name: "下载图片", exact: true }).click(),
    ]);
    const editedFile = outputDir + "/editorial-e4.png";
    await editedDownload.saveAs(editedFile);
    check("E4-export", "编辑后的混合模块可导出", pngSize(editedFile).sig === "PNG");
    await page.getByRole("tab", { name: "内容" }).click();
    await page.getByRole("button", { name: "升级为原生海报", exact: true }).click();
    const upgradeDialog = page.locator(".confirm-sheet");
    await upgradeDialog.getByRole("button", { name: "升级为原生海报", exact: true }).click();
    // A closing native dialog still makes background controls inert. Wait for
    // its actual dismissal before selectOption/fill (which do not hit-test).
    await upgradeDialog.waitFor({ state: "hidden" });
    const panel = page.locator(".native-editorial-controls.content-editor");
    await panel.waitFor({ state: "visible" });
    check("E6-B-no-json", "原生内容不再暴露 JSON 或模块树", await page.getByRole("button", { name: "编辑模块 JSON", exact: true }).count() === 0 && await page.locator(".native-tree").count() === 0);
    await panel.getByLabel("添加模块", { exact: true }).selectOption("paragraph");
    const picker = panel.getByLabel("选择模块", { exact: true });
    const id = await picker.inputValue();
    const extra = canvas.locator('[data-editorial-id="' + id + '"]');
    const newBody = panel.getByLabel("正文", { exact: true });
    await newBody.click();
    await newBody.fill("原生扩展模块");
    await extra.getByText("原生扩展模块", { exact: true }).waitFor({ state: "visible" }).catch(async error => {
      console.error("E6-B input diagnostic", { value: await newBody.inputValue(), canvasText: await extra.innerText(), messages: await panel.getByRole("alert").allTextContents(), pageErrors: page.errors });
      throw error;
    });
    await waitForNoteReady(page);
    check("E5-native", "原生升级并编辑超过六个顶层模块", await canvas.locator(".editorial-document > .editorial-block").count() > 6 && (await extra.innerText()).includes("原生扩展模块"));
    await page.getByRole("tab", { name: "样式" }).click();
    await extra.click();
    check("E6-B-selection", "从画布直接选择模块并打开内容面板", await picker.inputValue() === id && await extra.evaluate(el => el.classList.contains("content-editor-selected")));
    const bodyField = panel.getByLabel("正文", { exact: true });
    await bodyField.fill("原生可视化");
    await extra.getByText("原生可视化", { exact: true }).waitFor({ state: "visible" });
    await bodyField.fill("原生可视化编辑");
    await extra.getByText("原生可视化编辑", { exact: true }).waitFor({ state: "visible" });
    await waitForNoteReady(page);
    await extra.click();
    check("E6-B-reselect", "再次点选相同模块保留已编辑内容", await bodyField.inputValue() === "原生可视化编辑");
    check("E6-B-field", "内容编辑同步画布", (await extra.innerText()).includes("原生可视化编辑"));
    await panel.getByRole("button", { name: "撤销", exact: true }).click();
    await waitForNoteReady(page);
    check("E6-B-undo", "撤销恢复原生正文", (await extra.innerText()).includes("原生扩展模块"));
    await panel.getByRole("button", { name: "重做", exact: true }).click();
    await waitForNoteReady(page);
    check("E6-B-redo", "重做恢复编辑", (await extra.innerText()).includes("原生可视化编辑"));
    await panel.getByRole("button", { name: "复制", exact: true }).click();
    const copyId = await picker.inputValue();
    const copy = canvas.locator('[data-editorial-id="' + copyId + '"]');
    check("E6-B-copy", "复制使用独立模块 ID", copyId !== id && (await copy.innerText()).includes("原生可视化编辑"));
    await panel.getByRole("button", { name: "上移", exact: true }).click();
    check("E6-B-up", "上移改变兄弟模块顺序", await copy.evaluate(el => el.nextElementSibling?.dataset.editorialId) === id);
    await panel.getByRole("button", { name: "下移", exact: true }).click();
    check("E6-B-down", "下移恢复顺序", await copy.evaluate(el => el.previousElementSibling?.dataset.editorialId) === id);
    await panel.getByRole("button", { name: "删除", exact: true }).click();
    check("E6-B-delete", "删除复制模块保留原文", await copy.count() === 0 && await extra.count() === 1);
    const columns = canvas.locator('[data-editorial-block="columns"]').first();
    await picker.selectOption(await columns.getAttribute("data-editorial-id"));
    await panel.getByLabel("双栏比例", { exact: true }).selectOption("equal");
    await waitForNoteReady(page);
    check("E6-B-ratio", "双栏比例调整保留子模块", await columns.locator(".editorial-ratio-equal").count() === 1 && await columns.locator("[data-editorial-id]").count() >= 2);
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    if (await page.locator("#mobile-tab-style").getAttribute("aria-expanded") !== "true") await page.locator("#mobile-tab-style").click();
    await extra.click();
    check("E6-B-mobile", "窄屏画布选择与编辑控件不横向溢出", await picker.inputValue() === id &&
      await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1) &&
      await panel.getByRole("button", { name: "复制", exact: true }).evaluate(el => el.getBoundingClientRect().height >= 44));
    if (viewport) await page.setViewportSize(viewport);
    const [payload] = await Promise.all([
      page.waitForEvent("download", { timeout: 30000 }),
      page.getByRole("button", { name: "下载 Agent 发布 JSON", exact: true }).click(),
    ]);
    await payload.saveAs(outputDir + "/editorial-e5.json");
    const native = JSON.parse(await readFile(outputDir + "/editorial-e5.json", "utf8"));
    check("E5-agent-export", "生成兼容的原生 Agent 发布请求", payload.suggestedFilename() === "editorial-publication.json" && native.schemaVersion === 2 &&
      native.document.blocks.some(block => block.id === id && block.text === "原生可视化编辑"));

    // U4: native layouts preserve the canonical tree, nested IDs and edits.
    const nativeIds = await canvas.locator("[data-editorial-id]").evaluateAll(nodes => nodes.map(node => node.dataset.editorialId));
    const nativeWords = await canvas.locator(".editorial-document").evaluate(el => el.textContent);
    for (const [name, layout] of [[/混合康奈尔/, "hybrid-cornell"], [/经典康奈尔/, "classic-cornell"], [/自由手账/, "free-journal"], [/简约手札/, "minimal"]]) {
      await styleTab.click();
      await layoutRadio(name).click();
      await waitForNoteReady(page);
      const snapshot = await canvas.locator(".editorial-document").evaluate(el => ({
        layout: el.dataset.nativeLayout, ids: [...el.querySelectorAll("[data-editorial-id]")].map(node => node.dataset.editorialId), text: el.textContent,
      }));
      check("U4-native-" + layout, "原生文档切换版式保留全部内容与模块ID", snapshot.layout === layout && JSON.stringify(snapshot.ids) === JSON.stringify(nativeIds) && snapshot.text === nativeWords);
      await canvas.screenshot({ path: outputDir + "/u4-native-" + layout + ".png" });
      await extra.click();
      check("U4-select-" + layout, "跨版式点选仍进入原生编辑器", await picker.inputValue() === id && await extra.evaluate(el => el.classList.contains("content-editor-selected")));
    }
    const u4Viewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    if (await page.locator("#mobile-tab-style").getAttribute("aria-expanded") !== "true") await page.locator("#mobile-tab-style").click();
    await waitForNoteReady(page);
    await canvas.screenshot({ path: outputDir + "/u4-native-minimal-mobile.png" });
    await extra.click();
    check("U4-native-mobile", "原生简约手札在手机端可点选、内容面板无横向溢出", await picker.inputValue() === id &&
      await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (u4Viewport) await page.setViewportSize(u4Viewport);
    const [u4Payload] = await Promise.all([
      page.waitForEvent("download", { timeout: 30000 }),
      page.getByRole("button", { name: "下载 Agent 发布 JSON", exact: true }).click(),
    ]);
    await u4Payload.saveAs(outputDir + "/u4-native.json");
    const u4Native = JSON.parse(await readFile(outputDir + "/u4-native.json", "utf8"));
    check("U4-native-agent", "Agent JSON 保留所选版式与同一原生文档", u4Native.appearance.layout === "minimal" && JSON.stringify(u4Native.document) === JSON.stringify(native.document));
    await page.getByRole("tab", { name: "导出" }).click();
    const [u4Download] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.getByRole("button", { name: "下载图片", exact: true }).click(),
    ]);
    const u4File = outputDir + "/u4-native-export.png";
    await u4Download.saveAs(u4File);
    check("U4-native-export", "原生文档在普通版式可导出图片", pngSize(u4File).sig === "PNG");
    await styleTab.click();
    await layoutRadio(/杂志海报/).click();
    await waitForNoteReady(page);
    check("U4-native-restore", "切回海报恢复完整布局", await canvas.locator(".editorial-document").evaluate(el => el.textContent) === nativeWords && await canvas.locator(".editorial-document > .editorial-block").count() === native.document.blocks.length);

    // E6-A: exercise the same authored native tree in every trusted theme.
    await page.getByRole("tab", { name: "样式" }).click();
    const originalText = await canvas.locator(".editorial-document").innerText();
    const originalIds = await canvas.locator("[data-editorial-id]").evaluateAll((nodes) => nodes.map((node) => node.dataset.editorialId));
    const styles = [];
    for (const theme of ["classic", "modern", "academic", "oriental", "technology", "knowledge", "custom"]) {
      await page.locator(`.editorial-theme-choice[data-theme-id="${theme}"]`).click();
      await waitForNoteReady(page);
      const actual = await canvas.evaluate((el) => {
        const title = getComputedStyle(el.querySelector(".editorial-title"));
        const card = getComputedStyle(el.querySelector(".editorial-card"));
        const root = getComputedStyle(el);
        return { theme: el.dataset.editorialTheme, background: root.backgroundColor, ink: root.color,
          titleFamily: title.fontFamily, titleWeight: title.fontWeight, padding: root.padding, radius: card.borderRadius,
          ids: [...el.querySelectorAll("[data-editorial-id]")].map((node) => node.dataset.editorialId) };
      });
      styles.push(actual);
      check("E6-A-" + theme, "主题切换保留原生模块和内容", actual.theme === theme &&
        JSON.stringify(actual.ids) === JSON.stringify(originalIds) && await canvas.locator(".editorial-document").innerText() === originalText, JSON.stringify(actual));
      if (theme !== "custom") await canvas.screenshot({ path: outputDir + "/editorial-e6-" + theme + ".png" });
    }
    check("E6-A-themes", "六种预设有不同版心、字体或卡片几何与色板",
      new Set(styles.slice(0, 6).map((s) => s.background)).size === 6 &&
      new Set(styles.slice(0, 6).map((s) => [s.titleFamily, s.titleWeight, s.padding, s.radius].join("|"))).size === 6);
    await page.locator('.editorial-theme-choice[data-theme-id="technology"]').click();
    await waitForNoteReady(page);
    await page.getByRole("tab", { name: "导出" }).click();
    const titleBounds = await canvas.evaluate((el) => {
      const paper = el.getBoundingClientRect();
      const title = el.querySelector(".editorial-title").getBoundingClientRect();
      return { left: (title.left - paper.left) / paper.width, top: (title.top - paper.top) / paper.height,
        right: (title.right - paper.left) / paper.width, bottom: (title.bottom - paper.top) / paper.height };
    });
    const [darkDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.getByRole("button", { name: "下载图片", exact: true }).click(),
    ]);
    const darkFile = outputDir + "/editorial-e6-technology-export.png";
    await darkDownload.saveAs(darkFile);
    const png = await page.evaluate(async ({ base64, titleBounds }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      try {
        const w = bitmap.width, h = bitmap.height;
        const surface = document.createElement("canvas");
        surface.width = w;
        surface.height = h;
        const ctx = surface.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(bitmap, 0, 0);
        const closeTo = (data, i, rgb) => data[i + 3] === 255 &&
          rgb.every((channel, n) => Math.abs(data[i + n] - channel) <= 8);
        const countMatches = (data, colors) => {
          let count = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (colors.some((rgb) => closeTo(data, i, rgb))) count++;
          }
          return count;
        };
        // The Technology preset has 44px top and 46px left padding on an 840px
        // artboard. A 1%-3% of width square stays inside its empty paper margin.
        const start = Math.floor(w * 0.01);
        const end = Math.ceil(w * 0.03);
        const paper = ctx.getImageData(start, start, end - start, end - start).data;
        const paperPixels = paper.length / 4;
        const paperMatches = countMatches(paper, [[16, 28, 44]]);
        // Check actual title ink/accent, not a shadow, border or transparent pixel.
        const x0 = Math.max(0, Math.floor(titleBounds.left * w));
        const y0 = Math.max(0, Math.floor(titleBounds.top * h));
        const x1 = Math.min(w, Math.ceil(titleBounds.right * w));
        const y1 = Math.min(h, Math.ceil(titleBounds.bottom * h));
        const title = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
        const foregroundMatches = countMatches(title, [[233, 242, 250], [119, 217, 245]]);
        return { w, h, paperPixels, paperMatches, foregroundMatches };
      } finally {
        bitmap.close();
      }
    }, { base64: (await readFile(darkFile)).toString("base64"), titleBounds });
    const header = pngSize(darkFile);
    check("E6-A-export", "深色主题 PNG 保留纸色和标题前景", header.sig === "PNG" &&
      png.w > 0 && png.h > 0 && png.w === header.w && png.h === header.h &&
      png.paperPixels > 0 && png.paperMatches >= png.paperPixels * 0.99 && png.foregroundMatches >= 20,
      JSON.stringify(png));
    check("E3/E4/E5-errors", "杂志生成、编辑及导出无脚本错误", page.errors.length === 0, page.errors.join("; "));
  } finally {
    await context.close();
  }
}
