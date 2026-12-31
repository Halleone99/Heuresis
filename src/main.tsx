import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/400-italic.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/700-italic.css";
import "@fontsource/noto-serif/400-italic.css";
import "@fontsource/noto-serif/700.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "@fontsource/libre-caslon-display/400.css";
import "@fontsource/eb-garamond/400.css";
import "@fontsource/eb-garamond/500.css";
import "@fontsource/eb-garamond/400-italic.css";
import "@fontsource/noto-serif/400.css";
import App from "./App";
import { applyAppearance, watchAppearance } from "./lib/theme";
import { applyCardColours } from "./components/CardColoursEditor";
import { markAndroidRuntime } from "./lib/platform";
import FloatingQuickCapture from "./components/workspace/FloatingQuickCapture";
import "./styles.css";
import "./standalone-v2.css";
import "./settings-v2.css";
import "./brand.css";
import "./popup-system.css";
import "./components/review-background.css";
import "./library-refinements.css";
import "./capture-window.css";
import "./shell-modern.css";
import "./contextual-actions.css";
import "./new-words-topic.css";
import "./library-shell-elegance.css";
import "./desktop-density-pass.css";
import "./library-card-restoration.css";
import "./intelligent-ui.css";
import "./library-home-modern.css";
import "./library-home-finish.css";
import "./topic-modern.css";
import "./topic-table-v2.css";
import "./topic-filter-popovers.css";
import "./topic-filter-tickers.css";
import "./topic-elegance-pass.css";
import "./browse-modern.css";
import "./browse-compact.css";
import "./study-launch-modern.css";
import "./study-compact.css";
import "./study-direction-simple.css";
import "./sort-workspace-modern.css";
import "./vocabulary-modern.css";
import "./vocabulary-actions-polish.css";
import "./connections-general.css";
import "./catalogue-read-filters.css";
import "./tablet.css";
// Loaded last: the learning workspace and the shared shell around Study.
import "./components/workspace/workspace.css";
import "./components/workspace/literary.css";
// Loaded last to resolve legacy and workspace colours with one shared palette.
import "./theme/palettes.css";
import "./theme/card-tokens.css";
import "./components/workspace/note-window.css";
import "./components/workspace/note-formatting.css";
import "./components/workspace/note-reading-views.css";
import "./components/workspace/note-print.css";
import "./components/workspace/note-identity.css";
import "./notebook-shell-refresh.css";
import "./quick-capture-refresh.css";
// Android APK only: every rule is scoped to html[data-platform="android"] (see markAndroidRuntime).
import "./android-tablet.css";
import "./chinese-selection-themes.css";
import "./topic-tag-first.css";
import "./topic-card-controls.css";
import "./library-home-refresh.css";
import "./review-centre.css";
// Final Selection-page hierarchy overrides, after older topic and tablet rules.
import "./topic-smooth-navigation.css";
// The sign-in experience has its own blue visual language (the Before look).
import "./auth-blue.css";
// Sign-in in the New look: the mark, the name, one line, in the colours of the active design.
import "./signin.css";
// Daily review panel, ahead of canonical chrome's final palette rules.
import "./library-review-today.css";
// Final, homepage-only layout refinements and the compact Study preference.
import "./library-home-quiet.css";
// Canonical application chrome must be the final CSS import.
// Scoped to the single-mode homepage; canonical chrome remains the final CSS import.
import "./library-study-refined.css";
import "./study-home.css";
import "./study-knowledge-mode.css";
import "./theme/polish.css";
import "./theme/refined.css";
import "./theme/designs.css";
import "./theme/wallpaper.css";
import "./components/workspace/notes-v2.css";
// Sidebar styles (Settings → Appearance → Sidebar) own the section sidebar.
import "./theme/sidebar-styles.css";
// Small product-wide finishing touches (scrollbars, page fade, balanced headings).
import "./theme/finish.css";
// The New look, as one scoped file: it applies only under [data-look="finished"]. Before is the default.
// Its selectors are weighted so that it does not depend on where it loads.
import "./theme/finished.css";
import "./theme/chrome.css";
import { BootScreen } from "./components/ui/LoadingState";
import { lazySection, SectionBoundary } from "./components/ui/SectionBoundary";

// Secondary windows load their own code only when opened, so the main window
// does not parse the Review and card-capture screens at start-up.
const CaptureWindow = lazySection(() => import("./components/CaptureWindow"));
const CosmosWindow = lazySection(() => import("./components/CosmosWindow"));

const params = new URLSearchParams(window.location.search);
markAndroidRuntime();
// Every window uses the same appearance; updates propagate across windows.
applyAppearance();
applyCardColours();
watchAppearance();
const content = params.get("quick") === "1"
  ? <FloatingQuickCapture />
  : params.get("capture") === "1"
    ? <React.Suspense fallback={<BootScreen compact />}><CaptureWindow /></React.Suspense>
  : params.get("cosmos") === "1"
    ? <React.Suspense fallback={<BootScreen compact />}><CosmosWindow /></React.Suspense>
    : <App />;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><SectionBoundary name="Heuresis">{content}</SectionBoundary></React.StrictMode>,
);
