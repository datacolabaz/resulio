type Cell = string | number | null | undefined;

/**
 * One CSV cell. A leading =, +, - or @ would run as a formula in a spreadsheet, and student names
 * are free text, so such text gets an apostrophe in front.
 */
export function csvCell(value: Cell): string {
  if (typeof value === "number") return String(value);
  const text = value ?? "";
  const safe = /^[\s]*[=+\-@]/.test(text) || /^[\t\r]/.test(text) ? `'${text}` : text;
  return /[",;\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const toCsv = (rows: readonly (readonly Cell[])[]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n");

/** Saves the rows as a file. The BOM makes Excel read ə, ş, ğ as UTF-8. */
export function downloadCsv(fileName: string, rows: readonly (readonly Cell[])[]) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
