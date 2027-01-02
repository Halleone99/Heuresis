/** The first pages of the documents on screen: kept on this device, otherwise drawn from the document. */
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchSavedFile, type SavedFile } from "../../lib/catalogue/files";
import { hasPreview, keepPicture, keptPicture, previewOf } from "../../lib/catalogue/paper";

type Asked = Pick<SavedFile, "path" | "filename">;
/** How many documents are fetched at the same time for their first page. */
const LANES = 3;

export function usePictures() {
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>()), waiting = useRef<Asked[]>([]), busy = useRef(0), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const show = useCallback((path: string, picture: string | null) => {
    void keepPicture(path, picture ?? "");
    if (here.current && picture) setPictures((now) => ({ ...now, [path]: picture }));
  }, []);

  /** The last one asked for comes first: it is the front paper of a folder, or what was just opened. */
  const next = useCallback(() => {
    const file = here.current && busy.current < LANES ? waiting.current.pop() : undefined;
    if (!file) return;
    busy.current += 1;
    void fetchSavedFile(file.path).then((blob) => previewOf(blob, file.filename)).then((picture) => show(file.path, picture))
      .catch(() => undefined) // offline: tried again when the page is next opened
      .then(() => { busy.current -= 1; next(); });
  }, [show]);

  /** Called for a paper that comes on screen. */
  const ask = useCallback((file: Asked) => {
    if (asked.current.has(file.path) || !hasPreview(file.filename)) return;
    asked.current.add(file.path);
    void keptPicture(file.path).then((kept) => {
      if (kept === undefined) { waiting.current.push(file); next(); }
      else if (kept && here.current) setPictures((now) => ({ ...now, [file.path]: kept }));
    });
  }, [next]);

  /** A document that was just added is drawn from the file itself. */
  const draw = useCallback((path: string, file: File) => {
    asked.current.add(path);
    void previewOf(file, file.name).then((picture) => show(path, picture), () => asked.current.delete(path));
  }, [show]);
  return { pictures, ask, draw };
}
