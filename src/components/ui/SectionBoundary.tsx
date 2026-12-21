import { Component, Fragment, lazy, useState, type ComponentType, type ReactNode } from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";

const FILE_NOT_LOADED = /dynamically imported module|importing a module script|module script failed|preload CSS|ChunkLoadError|Loading chunk/i;
export function isLoadFailure(error: unknown) {
  return error instanceof Error && FILE_NOT_LOADED.test(`${error.name} ${error.message}`);
}

const resets = new Set<() => void>();
/**
 * React.lazy remembers a failed download for as long as the window is open. This keeps the
 * same behaviour and lets "Try again" ask for the file once more.
 */
export function lazySection<Props extends object>(load: () => Promise<{ default: ComponentType<Props> }>): ComponentType<Props> {
  let current = lazy(load);
  resets.add(() => { current = lazy(load); });
  return function LazySection(props: Props) {
    const [Section] = useState(() => current as unknown as ComponentType<Props>);
    return <Section {...props} />;
  };
}

type Props = { name: string; children: ReactNode };
type State = { error: unknown; attempt: number };
/**
 * Keeps a problem in one section from emptying the whole application. It never reloads by
 * itself: something unsaved may still be open elsewhere in the window.
 */
export class SectionBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0 };
  static getDerivedStateFromError(error: unknown): Partial<State> { return { error: error ?? new Error("Unknown problem") }; }
  componentDidCatch(error: unknown) { console.error(`${this.props.name} could not be shown`, error); }
  retry = () => {
    resets.forEach((reset) => reset());
    this.setState((state) => ({ error: null, attempt: state.attempt + 1 }));
  };
  render() {
    const { error, attempt } = this.state;
    if (!error) return <Fragment key={attempt}>{this.props.children}</Fragment>;
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    const notLoaded = isLoadFailure(error);
    return <div className="ws-error-panel" role="alert">
      <TriangleAlert size={16} aria-hidden="true" />
      <strong>{this.props.name} could not be opened.</strong>
      <span>{notLoaded
        ? offline
          ? "This part of Heuresis has not been downloaded in this window yet. Reconnect, then try again. The rest of Heuresis keeps working."
          : "Heuresis was probably updated since this window was opened. Reload to get the new version. What is already saved stays saved."
        : "Something went wrong while showing this page. Your saved work is not affected."}</span>
      <button type="button" className="ws-button is-small" onClick={this.retry}><RefreshCw size={13} aria-hidden="true" /> Try again</button>
      {offline ? null : <button type="button" className="ws-button is-small" onClick={() => window.location.reload()}>Reload Heuresis</button>}
    </div>;
  }
}
