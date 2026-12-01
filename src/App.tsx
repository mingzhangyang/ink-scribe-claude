import { lazy, Suspense, useEffect, useState } from "react";
import type { PublicConfig } from "../shared/api.ts";
import { fetchPublicConfig } from "./api.ts";
import { AppMenu } from "./components/AppMenu.tsx";
import { ConfirmDialog } from "./components/ConfirmDialog.tsx";
import { DeferredBoundary } from "./components/DeferredBoundary.tsx";
import { useT } from "./i18n/index.ts";
import { EditorPage } from "./pages/EditorPage.tsx";
import { applyUpdate, usePwa } from "./pwa/register.ts";
import { linkProps, useRoute } from "./router.ts";
import { resolveTheme, subscribeToPreferenceSync, usePreferences } from "./state/preferences.ts";

const DEFAULT_CONFIG: PublicConfig = { maxInputChars: 12_000, doodleEnabled: false, mock: false };
const THEME_COLORS = { light: "#f4f2ee", dark: "#18181b" } as const;
const GalleryPage = lazy(() => import("./pages/GalleryPage.tsx").then(m => ({ default: m.GalleryPage })));
const GuidePage = lazy(() => import("./pages/GuidePage.tsx").then(m => ({ default: m.GuidePage })));
const LegalPage = lazy(() => import("./pages/LegalPage.tsx").then(m => ({ default: m.LegalPage })));
const LibraryPage = lazy(() => import("./pages/LibraryPage.tsx").then(m => ({ default: m.LibraryPage })));
const NoteViewPage = lazy(() => import("./pages/NoteViewPage.tsx").then(m => ({ default: m.NoteViewPage })));

/** 把外观偏好写到 <html data-theme>；跟随系统时监听系统配色变化。 */
function useAppliedTheme() {
  const theme = usePreferences((s) => s.theme);
  useEffect(() => {
    const apply = () => {
      const resolved = resolveTheme(theme);
      document.documentElement.dataset.theme = resolved;
      // index.html 按系统配色提供两个 theme-color；手动选择主题后两者都改成当前主题的颜色
      document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", THEME_COLORS[resolved]));
    };
    apply();
    if (theme !== "system" || typeof matchMedia !== "function") return;
    const query = matchMedia("(prefers-color-scheme: light)");
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [theme]);
}

export function App() {
  const route = useRoute();
  const t = useT();
  const [config, setConfig] = useState<PublicConfig>(DEFAULT_CONFIG);
  const [toast, setToast] = useState<string | null>(null);
  const { updateReady } = usePwa();
  const [updateDismissed, setUpdateDismissed] = useState(false);
  // 页面可把自己的操作按钮渲染到顶栏菜单左侧
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null);
  useAppliedTheme();

  useEffect(() => subscribeToPreferenceSync(), []);

  useEffect(() => {
    // 直接访问英文笔记时 Worker 会把 <html lang> 设为笔记语言；应用界面按界面语言标注，笔记画布自行标注语言
    document.documentElement.lang = t.htmlLang;
  }, [t]);

  useEffect(() => {
    void fetchPublicConfig().then((c) => c && setConfig(c));
  }, []);

  useEffect(() => {
    if (route.name === "editor") document.title = t.app.documentTitle;
    if (route.name === "not-found") document.title = `${t.app.notFound} · ${t.app.name}`;
  }, [route.name, t]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <div className="app">
      <header className="app-header">
        <a className="brand" {...linkProps("/")}>
          <img className="brand-mark" src="/logo.svg" alt="" width={38} height={38} />
          <div>
            <h1>{t.app.name}</h1>
            <p>{t.app.tagline}</p>
          </div>
        </a>
        <div className="app-header-actions">
          <div className="app-header-slot" ref={setHeaderActions} />
          <AppMenu route={route} mock={config.mock} />
        </div>
      </header>

      <DeferredBoundary key={route.name === "note" ? `note:${route.id}` : route.name}>
        <Suspense fallback={<main className="page-center" role="status">{t.gallery.loading}</main>}>
          {route.name === "editor" ? <EditorPage config={config} headerActions={headerActions} onToast={setToast} /> : null}
          {route.name === "gallery" ? <GalleryPage /> : null}
          {route.name === "library" ? <LibraryPage /> : null}
          {route.name === "guide" ? <GuidePage /> : null}
          {route.name === "privacy" || route.name === "terms" ? <LegalPage page={route.name} /> : null}
          {route.name === "note" ? <NoteViewPage id={route.id} onToast={setToast} /> : null}
          {route.name === "not-found" ? (
            <main className="page-center">
              <div className="empty-state">
                <h2>{t.app.notFound}</h2>
                <p className="hint">{t.app.notFoundDescription}</p>
                <div className="button-row">
                  <a className="btn btn-secondary" {...linkProps("/")}>{t.app.backToEditor}</a>
                  <a className="btn btn-secondary" {...linkProps("/gallery")}>{t.app.gallery}</a>
                </div>
              </div>
            </main>
          ) : null}
        </Suspense>
      </DeferredBoundary>

      <ConfirmDialog />

      {updateReady && !updateDismissed ? (
        <div className="pwa-update" role="status">
          <span>{t.app.updateReady}</span>
          <button type="button" className="btn btn-primary btn-small" onClick={applyUpdate}>
            {t.app.updateReload}
          </button>
          <button type="button" className="btn btn-secondary btn-small" onClick={() => setUpdateDismissed(true)}>
            {t.app.updateLater}
          </button>
        </div>
      ) : null}

      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
