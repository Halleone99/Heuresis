import { placeCaret } from "./editing";

/** What can be done with the table the caret is in. */
export type TableAction = "row-above" | "row-below" | "column-left" | "column-right" | "delete-row" | "delete-column" | "delete-table";

export function cellAtCaret(field: HTMLElement | null): HTMLTableCellElement | null {
  const anchor = window.getSelection()?.anchorNode;
  const cell = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest<HTMLTableCellElement>("td, th") ?? null;
  return cell && field?.contains(cell) ? cell : null;
}
function emptyCell(tag: "td" | "th") {
  const cell = document.createElement(tag);
  if (tag === "th") cell.setAttribute("scope", "col");
  cell.append(document.createElement("br"));
  return cell;
}
const changed = (field: HTMLElement) => field.dispatchEvent(new InputEvent("input", { bubbles: true }));

/** An empty table of three columns below the caret's line, or in its place when that is empty. */
export function insertTable(field: HTMLElement) {
  const table = document.createElement("table");
  table.className = "nb-table";
  table.dataset.tableStyle = "plain";
  const head = table.createTHead().insertRow();
  for (let column = 0; column < 3; column += 1) head.append(emptyCell("th"));
  const body = table.createTBody();
  for (let row = 0; row < 2; row += 1) { const line = body.insertRow(); for (let column = 0; column < 3; column += 1) line.append(emptyCell("td")); }
  const selection = window.getSelection();
  let line: Node | null = selection?.rangeCount && field.contains(selection.getRangeAt(0).startContainer) ? selection.getRangeAt(0).startContainer : field.lastChild;
  if (line === field) line = field.childNodes[Math.min(selection!.getRangeAt(0).startOffset, field.childNodes.length - 1)] ?? null;
  while (line && line.parentNode !== field) line = line.parentNode;
  if (!line) field.append(table);
  else if (line instanceof HTMLElement && !(line.textContent ?? "").trim() && !line.querySelector("table, img, hr")) line.replaceWith(table);
  else (line as ChildNode).after(table);
  // There is always a line below, to go on writing.
  if (!table.nextElementSibling) { const after = document.createElement("p"); after.append(document.createElement("br")); table.after(after); }
  placeCaret(head.cells[0], false);
  changed(field);
}

export function changeTable(field: HTMLElement, action: TableAction) {
  const cell = cellAtCaret(field);
  const row = cell?.closest("tr");
  const table = cell?.closest("table");
  const body = table?.tBodies[0];
  if (!cell || !row || !table || !body) return;
  const column = cell.cellIndex;
  const width = row.cells.length;
  let next: HTMLElement | null = cell;
  const line = () => { const made = document.createElement("tr"); for (let index = 0; index < width; index += 1) made.append(emptyCell("td")); return made; };
  if (action === "row-above" || action === "row-below") {
    const made = line();
    // Above the heading there is no row: the first one comes right below it.
    if (row.parentElement !== body) body.prepend(made); else if (action === "row-above") row.before(made); else row.after(made);
    next = made.cells[column];
  } else if (action === "column-left" || action === "column-right") {
    for (const item of Array.from(table.rows)) {
      const made = emptyCell(item.parentElement?.tagName === "THEAD" ? "th" : "td");
      if (action === "column-left") item.cells[column].before(made); else item.cells[column].after(made);
    }
    next = row.cells[action === "column-left" ? column : column + 1];
  } else if (action === "delete-row" && row.parentElement === body && body.rows.length > 1) {
    next = ((row.nextElementSibling ?? row.previousElementSibling) as HTMLTableRowElement).cells[column];
    row.remove();
  } else if (action === "delete-column" && width > 2) {
    next = row.cells[column === width - 1 ? column - 1 : column + 1];
    for (const item of Array.from(table.rows)) item.cells[column]?.remove();
  } else {
    // The last row or a table of two columns: nothing would be left of it as a table.
    let after = table.nextElementSibling as HTMLElement | null;
    if (!after) { after = document.createElement("p"); after.append(document.createElement("br")); table.after(after); }
    table.remove();
    next = after;
  }
  if (next) placeCaret(next, false);
  changed(field);
}
