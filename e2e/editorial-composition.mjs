// Real browser generation flow with a deterministic, source-grounded response.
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
      await route.fulfill({ json: { note, meta: { requestId: "editorial-e3", model: "test", latencyMs: 1, attempts: 1, warnings: [] } } });
    });
    await openInput(page);
    const input = page.locator(".input-panel");
    const toggle = input.locator(".options-toggle");
    if (await input.locator(".options-fields").isHidden()) await toggle.click();
    await input.getByLabel("版式", { exact: true }).selectOption("editorial");
    await input.locator(".source-text").fill(source);
    await input.getByRole("button", { name: "生成杂志海报", exact: true }).click();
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
    check("E3-errors", "杂志生成与导出无脚本错误", page.errors.length === 0, page.errors.join("; "));
  } finally {
    await context.close();
  }
}
