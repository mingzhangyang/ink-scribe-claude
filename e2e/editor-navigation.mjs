// Navigate through the actual visible editor controls, not hidden desktop tabs.
export async function openEditorTab(page, id) {
  const mobile = page.locator("#mobile-tab-" + id);
  const desktop = page.locator("#tab-" + id);
  if (await mobile.isVisible()) {
    if (await mobile.getAttribute("aria-expanded") !== "true") await mobile.click();
  } else {
    if (await desktop.getAttribute("aria-selected") !== "true") await desktop.click();
  }
  await page.locator("#tabpanel-" + id).waitFor({ state: "visible" });
}
