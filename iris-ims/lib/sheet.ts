import ExcelJS from "exceljs";

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { rows.at(-1)!.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      rows.at(-1)!.push(cell); cell = ""; rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter((r) => r.some((x) => x.trim()));
}

/** Reads the first sheet of a CSV or XLSX file into objects keyed by lower-case header. */
export async function readRows(file: File): Promise<Record<string, string>[]> {
  let grid: string[][];
  if (file.name.toLowerCase().endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as any);
    grid = [];
    wb.worksheets[0]?.eachRow((row) => {
      const cells: string[] = [];
      for (let i = 1; i <= row.cellCount; i++) {
        const c = row.getCell(i);
        cells.push(c.value instanceof Date ? c.value.toISOString().slice(0, 10) : String(c.text ?? "").trim());
      }
      grid.push(cells);
    });
  } else grid = parseCsv(await file.text());
  const [head, ...body] = grid;
  if (!head) return [];
  const keys = head.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

export function parseDate(v: string): string {
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v);
  const iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : v;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(Date.parse(iso))) throw new Error(`"${v}" is not a date (use DD/MM/YYYY).`);
  return iso;
}

// A leading = + - @ can execute as a formula when the file is opened in a spreadsheet.
const safe = (v: unknown) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v ?? "");

export function toCsv(head: string[], rows: unknown[][]) {
  const cell = (v: unknown) => { const s = String(safe(v)); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

export async function toXlsx(head: string[], rows: unknown[][], sheet = "Data") {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  ws.addRow(head).font = { bold: true };
  rows.forEach((r) => ws.addRow(r.map(safe)));
  ws.columns.forEach((c) => (c.width = 18));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
