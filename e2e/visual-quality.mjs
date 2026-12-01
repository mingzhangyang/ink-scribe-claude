// Run against an existing mock server (E2E_BASE_URL); set PLAYWRIGHT_*_PATH
// when using local browser binaries instead of Playwright's installed versions.
import { chromium, firefox, webkit } from "playwright";
import { readFile, mkdir, writeFile } from "node:fs/promises";

const url = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173/";
const output = process.env.E2E_OUTPUT_DIR;
const engines = [
  ["chromium", chromium, process.env.PLAYWRIGHT_CHROMIUM_PATH],
  ["firefox", firefox, process.env.PLAYWRIGHT_FIREFOX_PATH],
  ["webkit", webkit, process.env.PLAYWRIGHT_WEBKIT_PATH],
];
const languages = [
  { locale: "zh-CN", download: "下载图片" },
  { locale: "en-US", download: "Download image" },
];
if (output) await mkdir(output, { recursive: true });
let failures = 0;

for (const [name, engine, executablePath] of engines) {
  let browser;
  try {
    browser = await engine.launch(executablePath ? { executablePath } : {});
    for (const language of languages) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 }, locale: language.locale,
        acceptDownloads: true, serviceWorkers: "block",
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      try {
        await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
        await page.locator('.note-page[data-render-status="ready"]').waitFor({ timeout: 60_000 });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        await page.locator("#mobile-tab-export").click();
        await page.getByRole("radio", { name: "1x", exact: true }).click();
        const [download] = await Promise.all([
          page.waitForEvent("download", { timeout: 90_000 }),
          page.getByRole("button", { name: language.download, exact: true }).click(),
        ]);
        const exported = await readFile(await download.path());
        await page.locator("#mobile-tab-export").click();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const preview = await page.locator(".note-page").screenshot({ animations: "disabled" });
        if (output) {
          const prefix = `${output}/${name}-${language.locale}`;
          await Promise.all([writeFile(`${prefix}-preview.png`, preview), writeFile(`${prefix}-export.png`, exported)]);
        }
        // Resample the full-resolution export to the on-screen preview. Allow
        // for different antialiasing while catching missing or displaced content.
        const comparison = await page.evaluate(async ({ preview, exported }) => {
          const bitmap = data => createImageBitmap(new Blob(
            [Uint8Array.from(atob(data), character => character.charCodeAt(0))], { type: "image/png" },
          ));
          const [a, b] = await Promise.all([bitmap(preview), bitmap(exported)]);
          const canvas = document.createElement("canvas");
          canvas.width = a.width;
          canvas.height = a.height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(a, 0, 0);
          const first = ctx.getImageData(0, 0, a.width, a.height).data;
          ctx.clearRect(0, 0, a.width, a.height);
          ctx.drawImage(b, 0, 0, a.width, a.height);
          const second = ctx.getImageData(0, 0, a.width, a.height).data;
          let difference = 0;
          let obvious = 0;
          for (let i = 0; i < first.length; i += 4) {
            const delta = (Math.abs(first[i] - second[i]) + Math.abs(first[i + 1] - second[i + 1]) + Math.abs(first[i + 2] - second[i + 2])) / 3;
            difference += delta;
            if (delta > 40) obvious++;
          }
          const pixels = first.length / 4;
          return { preview: [a.width, a.height], exported: [b.width, b.height], meanDifference: difference / pixels, differentPercent: 100 * obvious / pixels };
        }, { preview: preview.toString("base64"), exported: exported.toString("base64") });
        const ok = overflow <= 0 && comparison.exported[0] === 840 && comparison.exported[1] === 1188 &&
          comparison.meanDifference < 12 && comparison.differentPercent < 8 && errors.length === 0;
        if (!ok) failures++;
        console.log(`${ok ? "PASS" : "FAIL"} ${name} ${language.locale} ${JSON.stringify({ overflow, ...comparison, errors })}`);
      } catch (error) {
        failures++;
        console.error(`FAIL ${name} ${language.locale}:`, error);
      } finally {
        await context.close();
      }
    }
  } catch (error) {
    failures++;
    console.error(`FAIL ${name} launch:`, error);
  } finally {
    await browser?.close();
  }
}
if (failures) process.exitCode = 1;
