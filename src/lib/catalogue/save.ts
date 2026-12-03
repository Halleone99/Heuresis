import { isAndroidRuntime } from "../platform";

/**
 * Handing a downloaded file to the person, per runtime:
 *  - browser and Windows app (WebView2): a normal download (Windows: the Downloads folder);
 *  - Android app: the WebView has no download handler, so the APK's MainActivity
 *    exposes HeuresisAndroidFiles (see .github/workflows/tauri-android.yml),
 *    which writes to Downloads/Heuresis through MediaStore.
 */
type AndroidFiles = {
  saveFile?: (name: string, mime: string, base64: string) => string;
  savePdf?: (name: string, base64: string) => string;
};

export function safeFileName(title: string, extension = "pdf") {
  const base = title.normalize("NFC").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "Heuresis article";
  return `${base}.${extension}`;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("Could not prepare the file."));
    reader.readAsDataURL(blob);
  });
}

export type SaveOutcome = { where: string };

export async function savePdfFile(bytes: Uint8Array, fileName: string): Promise<SaveOutcome> {
  return saveDownloadedFile(new Blob([bytes as BlobPart], { type: "application/pdf" }), fileName);
}

export async function saveDownloadedFile(blob: Blob, fileName: string): Promise<SaveOutcome> {
  const app = "__TAURI_INTERNALS__" in window;
  // A browser on Android downloads normally. The app uses its native bridge.
  if (app && isAndroidRuntime()) {
    const bridge = (window as unknown as { HeuresisAndroidFiles?: AndroidFiles }).HeuresisAndroidFiles;
    const mime = blob.type || "application/octet-stream";
    const canSavePdf = mime === "application/pdf" && bridge?.savePdf;
    if (!bridge?.saveFile && !canSavePdf) throw new Error("Install the latest Heuresis APK or download this file from the desktop app.");
    const base64 = await toBase64(blob);
    const result = bridge?.saveFile ? bridge.saveFile(fileName, mime, base64) : bridge?.savePdf?.(fileName, base64);
    if (!result || result.startsWith("error:")) throw new Error(`The file could not be saved${result ? `: ${result.slice(6)}` : "."}`);
    return { where: result };
  }
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = "noopener";
    document.body.append(anchor);
    try { anchor.click(); } finally { anchor.remove(); }
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return { where: app ? "your Downloads folder" : "your browser's downloads" };
}
