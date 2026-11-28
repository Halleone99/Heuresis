import { prefersSingleWindowNavigation } from "./platform";

const COMPANION_WINDOW = "notebook-companion";
const COMPANION_REQUEST = "heuresis:companion-note";

/** Writing windows have independent drafts. Lesson reference uses a reusable window. */
export type NoteWindowLaunch =
  | { noteId: string; topicId?: never; companion?: boolean }
  | { topicId: string; noteId?: never; companion?: never };

export class NoteWindowBlockedError extends Error {}

export function subscribeToCompanionNotes(onNote: (id: string) => void) {
  function takePendingNote(storage: () => Storage) {
    try {
      const target = storage();
      const id = target.getItem(COMPANION_REQUEST);
      if (id) target.removeItem(COMPANION_REQUEST);
      return id;
    } catch { return null; }
  }

  if ("__TAURI_INTERNALS__" in window) {
    let active = true;
    const subscription = import("@tauri-apps/api/webviewWindow").then(async ({ getCurrentWebviewWindow }) => {
      const unlisten = await getCurrentWebviewWindow().listen<string>(COMPANION_REQUEST, ({ payload }) => {
        if (active && typeof payload === "string") onNote(takePendingNote(() => localStorage) ?? payload);
      });
      const pending = active ? takePendingNote(() => localStorage) : null;
      if (pending) onNote(pending);
      return unlisten;
    }).catch((error) => { console.error("Could not listen for companion requests", error); });
    return () => { active = false; void subscription.then((unlisten) => unlisten?.()).catch(console.error); };
  }

  const receive = (event: MessageEvent) => {
    if (event.origin !== window.location.origin || event.data?.type !== COMPANION_REQUEST || typeof event.data.noteId !== "string") return;
    onNote(takePendingNote(() => sessionStorage) ?? event.data.noteId);
  };
  window.addEventListener("message", receive);
  const pending = takePendingNote(() => sessionStorage);
  if (pending) onNote(pending);
  return () => window.removeEventListener("message", receive);
}

export async function openNoteWindow({ noteId, topicId, companion }: NoteWindowLaunch): Promise<void> {
  if (!noteId && !topicId) throw new Error("Choose a note or topic first.");
  if (prefersSingleWindowNavigation()) throw new Error("Separate note windows are available on desktop. Notes still open normally in Notebook.");

  const windowId = crypto.randomUUID();
  const params = new URLSearchParams({ noteWindow: "1" });
  if (companion) params.set("companion", "1");
  if (noteId) params.set("noteId", noteId);
  else {
    params.set("topicId", topicId!);
    // Independent drafts: three blank note windows must never overwrite each other.
    params.set("draftKey", windowId);
  }
  const url = `index.html?${params.toString()}`;
  const width = companion ? 460 : 900;
  const height = companion ? 680 : 760;

  if ("__TAURI_INTERNALS__" in window) {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    if (companion) {
      try { localStorage.setItem(COMPANION_REQUEST, noteId!); } catch { /* The event and initial URL still work. */ }
      const existing = await WebviewWindow.getByLabel(COMPANION_WINDOW);
      if (existing) {
        await existing.emitTo(COMPANION_WINDOW, COMPANION_REQUEST, noteId);
        await existing.setFocus();
        return;
      }
    }
    const popup = new WebviewWindow(companion ? COMPANION_WINDOW : `notebook-${windowId}`, {
      url, title: companion ? "Lesson Companion · Heuresis" : "Note · Heuresis", width, height,
      minWidth: companion ? 320 : 540, minHeight: companion ? 360 : 440, center: true, focus: true,
      resizable: true, decorations: true, alwaysOnTop: false,
    });
    await new Promise<void>((resolve, reject) => {
      void popup.once("tauri://created", () => resolve());
      void popup.once("tauri://error", (event) => reject(new Error(`Could not open note window: ${String(event.payload)}`)));
    });
    return;
  }

  const left = Math.round(Math.max(window.screenX, window.screenX + window.outerWidth - width - 20));
  const top = Math.round(window.screenY + 48);
  const position = companion ? `,left=${left},top=${top}` : "";
  const popup = window.open(companion ? "" : url, companion ? COMPANION_WINDOW : `heuresis-note-${windowId}`,
    `popup,width=${width},height=${height},resizable=yes,scrollbars=yes${position}`);
  if (!popup) throw new NoteWindowBlockedError("Your browser blocked the note window. Allow pop-ups for Heuresis.");
  if (companion) {
    let isCompanion = false;
    try { isCompanion = new URL(popup.location.href).searchParams.get("companion") === "1"; }
    catch { /* The named window may have navigated to another origin. */ }
    if (isCompanion) {
      // Retain a request sent while the new companion is still loading.
      try { popup.sessionStorage.setItem(COMPANION_REQUEST, noteId!); } catch { /* Live messages still work. */ }
      popup.postMessage({ type: COMPANION_REQUEST, noteId }, window.location.origin);
    } else {
      popup.location.replace(new URL(url, window.location.href).href);
    }
  }
  popup.focus();
}

export async function closeNoteWindow(): Promise<void> {
  if ("__TAURI_INTERNALS__" in window) {
    const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    await getCurrentWebviewWindow().close();
  } else window.close();
}
