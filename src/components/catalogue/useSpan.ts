import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { SpanEdge } from "../../lib/catalogue/editBlocks";
import { offsetInText } from "./editing";

/**
 * Selecting text over several blocks. Every field of the pages is editable on its own, and a
 * selection cannot leave an editable field; so while the mouse is drawn from one block into
 * another (or everything is chosen with Ctrl+A), the fields are plain text, and the browser
 * selects across them as on any page. The next press or key makes them editable again.
 */
export function useSpan({ canvasRef, contentOf, enabled }: {
  canvasRef: RefObject<HTMLDivElement | null>; contentOf: (blockId: string) => string | null; enabled: boolean;
}) {
  const [spanning, setSpanning] = useState(false);
  const active = useRef(false);
  const press = useRef<{ field: HTMLElement; node: Node; offset: number } | null>(null);

  const begin = useCallback(() => {
    if (active.current) return;
    active.current = true;
    for (const field of Array.from(canvasRef.current?.querySelectorAll<HTMLElement>(".ct-live-page .ap-editable") ?? [])) {
      field.dataset.editing = field.getAttribute("contenteditable") ?? "true";
      field.setAttribute("contenteditable", "false");
    }
    setSpanning(true);
  }, [canvasRef]);
  const end = useCallback(() => {
    if (!active.current) return;
    active.current = false;
    for (const field of Array.from(canvasRef.current?.querySelectorAll<HTMLElement>(".ap-editable[data-editing]") ?? [])) {
      field.setAttribute("contenteditable", field.dataset.editing ?? "true");
      delete field.dataset.editing;
    }
    setSpanning(false);
  }, [canvasRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !enabled) return;
    const pointAt = (x: number, y: number) => {
      const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
      const position = doc.caretPositionFromPoint?.(x, y);
      if (position) return { node: position.offsetNode, offset: position.offset };
      const range = doc.caretRangeFromPoint?.(x, y);
      return range ? { node: range.startContainer, offset: range.startOffset } : null;
    };
    const onDown = (event: MouseEvent) => {
      if (active.current && !event.shiftKey) end();
      press.current = null;
      const field = event.button === 0 ? (event.target as HTMLElement).closest<HTMLElement>(".ct-live-page .ap-editable") : null;
      const point = field ? pointAt(event.clientX, event.clientY) : null;
      if (field && point && field.contains(point.node)) press.current = { field, ...point };
    };
    const onMove = (event: MouseEvent) => {
      const start = press.current;
      if (!start || !(event.buttons & 1)) { press.current = null; return; }
      const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>(".ct-live-page [data-block-id]");
      if (!active.current && (!over || over.contains(start.field))) return;
      if (!start.field.isConnected) return;
      begin();
      const point = pointAt(event.clientX, event.clientY);
      const page = point && (point.node instanceof Element ? point.node : point.node.parentElement)?.closest(".ct-live-page");
      if (point && page) window.getSelection()?.setBaseAndExtent(start.node, start.offset, point.node, point.offset);
    };
    const onUp = () => {
      const start = press.current;
      press.current = null;
      if (!active.current || !start) return;
      const selection = window.getSelection();
      // Back in the field where it began: an ordinary selection.
      if (selection?.rangeCount && start.field.contains(selection.anchorNode) && start.field.contains(selection.focusNode)) {
        const range = selection.getRangeAt(0).cloneRange();
        end();
        start.field.focus({ preventScroll: true });
        selection.removeAllRanges();
        selection.addRange(range);
      }
    };
    canvas.addEventListener("mousedown", onDown, true);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      canvas.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [begin, canvasRef, enabled, end]);

  /** The whole article. */
  const selectAll = useCallback(() => {
    const fields = Array.from(canvasRef.current?.querySelectorAll<HTMLElement>(".ct-live-page .ap-editable") ?? []);
    if (!fields.length) return;
    begin();
    const range = document.createRange();
    range.setStartBefore(fields[0].firstChild ?? fields[0]);
    const last = fields[fields.length - 1];
    range.setEnd(last, last.childNodes.length);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, [begin, canvasRef]);

  /** The two ends of the selection in terms of blocks. */
  const edges = useCallback((): { start: SpanEdge; end: SpanEdge } | null => {
    const selection = window.getSelection();
    const canvas = canvasRef.current;
    if (!active.current || !canvas || !selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const blocks = Array.from(canvas.querySelectorAll<HTMLElement>(".ct-live-page [data-block-id]")).filter((block) => range.intersectsNode(block));
    if (!blocks.length) return null;
    const edge = (block: HTMLElement, node: Node, offset: number): SpanEdge => {
      const blockId = block.dataset.blockId ?? "";
      const text = block.querySelector<HTMLElement>(":scope > .ap-text-body");
      if (block.classList.contains("ap-text") && text?.contains(node)) { const content = contentOf(blockId); return { blockId, offset: content === null ? null : offsetInText(text, node, offset, content) }; }
      const title = block.querySelector<HTMLElement>(".ap-section-title");
      if (title?.contains(node)) { const before = document.createRange(); before.selectNodeContents(title); before.setEnd(node, offset); return { blockId, offset: before.toString().length }; }
      return { blockId, offset: null };
    };
    return { start: edge(blocks[0], range.startContainer, range.startOffset), end: edge(blocks[blocks.length - 1], range.endContainer, range.endOffset) };
  }, [canvasRef, contentOf]);

  return { spanning, isSpanning: () => active.current, begin, end, selectAll, edges };
}
