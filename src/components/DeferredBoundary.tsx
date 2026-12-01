import { Component, type ReactNode } from "react";
import { useT } from "../i18n/index.ts";

class LoadBoundary extends Component<{ children: ReactNode; message: string; reload: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="alert alert-error" role="alert">
      <span>{this.props.message}</span>
      <button type="button" className="btn btn-small btn-secondary" onClick={() => window.location.reload()}>{this.props.reload}</button>
    </div>;
  }
}

/** A failed optional chunk must not remove the editor and the current work. */
export function DeferredBoundary({ children }: { children: ReactNode }) {
  const t = useT();
  return <LoadBoundary message={t.app.moduleLoadFailed} reload={t.app.updateReload}>{children}</LoadBoundary>;
}
