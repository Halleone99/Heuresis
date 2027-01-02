/// <reference types="vite/client" />
/**
 * Documents drawn by Heuresis itself: the pages of a PDF on a canvas (a tablet shows no PDF inside a page), and the
 * first page as a small picture. That picture is kept on this device only, so a document is fetched for it once.
 * pdf.js is loaded with the first PDF.
 */
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFWorker } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { isImage, isPdf } from "./documentKinds";

type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
/** pdf.js and its one worker, which all documents share: starting one takes longer than drawing a page. */
let library: Promise<Pdfjs & { worker: PDFWorker }> | undefined;
function pdfjs() {
  library ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((loaded) => {
    loaded.GlobalWorkerOptions.workerSrc = workerUrl;
    return { ...loaded, worker: new loaded.PDFWorker() };
  });
  library.catch(() => { library = undefined; });
  return library;
}

export async function openPdf(blob: Blob): Promise<PDFDocumentLoadingTask> {
  const [{ getDocument, worker }, data] = await Promise.all([pdfjs(), blob.arrayBuffer()]);
  const task = getDocument({ data, worker, isEvalSupported: false });
  task.promise.catch(() => undefined); // closed before it was read
  return task;
}

export async function drawPage(pdf: PDFDocumentProxy, number: number, width: number, stop: () => boolean = () => false): Promise<HTMLCanvasElement | null> {
  const page = await pdf.getPage(number);
  if (stop()) return null;
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
  return canvas;
}

const WIDTH = 420, TALLEST = 600;
async function firstPage(blob: Blob, name: string): Promise<HTMLCanvasElement | null> {
  if (isPdf({ name })) {
    const task = await openPdf(blob);
    try { return await drawPage(await task.promise, 1, WIDTH); } finally { void task.destroy(); }
  }
  const bitmap = await createImageBitmap(blob), canvas = document.createElement("canvas"), scale = Math.min(1, WIDTH / bitmap.width);
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

export const hasPreview = (name: string) => isPdf({ name }) || isImage({ name });
/** Null when there is nothing to show: a Word file, a locked PDF. Throws when it could not be tried. */
export async function previewOf(blob: Blob, name: string): Promise<string | null> {
  if (!hasPreview(name)) return null;
  if (isPdf({ name })) await pdfjs();
  try {
    let page = await firstPage(blob, name);
    if (!page) return null;
    if (page.height > TALLEST) {
      const top = document.createElement("canvas");
      top.width = page.width; top.height = TALLEST;
      top.getContext("2d")!.drawImage(page, 0, 0);
      page = top;
    }
    return page.toDataURL("image/jpeg", 0.82);
  } catch { return null; }
}

/* ── The small pictures, on this device ── */
const DB = "heuresis-document-pictures-v1", STORE = "pictures";
let opened: Promise<IDBDatabase> | undefined;
function pictures(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  opened.catch(() => { opened = undefined; });
  return opened;
}
async function withPictures<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const store = (await pictures()).transaction(STORE, mode).objectStore(STORE);
    return await new Promise<T>((resolve, reject) => { const request = act(store); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  } catch { return undefined; } // no storage: it is drawn again next time
}
/** "" means that it was tried and there is nothing to show. */
export const keptPicture = (path: string) => withPictures<string | undefined>("readonly", (store) => store.get(path));
export const keepPicture = (path: string, picture: string) => withPictures("readwrite", (store) => store.put(picture, path));
export const forgetPicture = (path: string) => withPictures("readwrite", (store) => store.delete(path));
