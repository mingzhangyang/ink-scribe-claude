import { Component, type ReactNode } from "react";
import { useT } from "../i18n/index.ts";
import { confirmAction } from "./ConfirmDialog.tsx";

class LoadBoundary extends Component<{ children: ReactNode; message: string; reload: string; onReload: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="alert alert-error" role="alert">
      <span>{this.props.message}</span>
      <button type="button" className="btn btn-small btn-secondary" onClick={this.props.onReload}>{this.props.reload}</button>
    </div>;
  }
}

/** A failed optional chunk must not remove the editor and the current work. */
export function DeferredBoundary({ children }: { children: ReactNode }) {
  const t = useT();
  // Do not rely on beforeunload: autosave can be disabled, suspended or unavailable.
  async function reload() {
    if (await confirmAction(t.app.moduleReloadConfirm, t.app.updateReload, { danger: true })) {
      window.location.reload();
    }
  }
  return <LoadBoundary message={t.app.moduleLoadFailed} reload={t.app.updateReload} onReload={() => void reload()}>{children}</LoadBoundary>;
}
