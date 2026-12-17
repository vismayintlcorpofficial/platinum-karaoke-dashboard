"use client";

import { Download } from "lucide-react";
import { useCan } from "./_user-context";

function cellValue(col, row) {
  if (col.exportValue) return col.exportValue(row);
  const raw = row[col.key];
  // Real numbers (plays, counts) export as plain numbers, not "1,234"
  if (typeof raw === "number" && !col.key.startsWith("_")) return raw;
  if (col.render) {
    const shown = col.render(row);
    if (typeof shown === "string" || typeof shown === "number") return shown;
  }
  return raw ?? "";
}

function toCsv(rows, columns) {
  const escape = value => {
    const text = String(value ?? "");
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = columns.map(col => escape(col.label));
  const lines = rows.map(row => columns.map(col => escape(cellValue(col, row))));
  return [header, ...lines].map(line => line.join(",")).join("\r\n");
}

// Downloads the table's rows (all pages, with the current search + sort)
// as a CSV that opens in Excel / Google Sheets. Only shown to roles with
// the "export" permission (Super Admin).
export function ExportCsvButton({ rows, columns, name = "platinum-karaoke" }) {
  const allowed = useCan("export");
  if (!allowed) return null;

  function download() {
    const csv = "﻿" + toCsv(rows, columns); // BOM so Excel reads UTF-8
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const date = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `${name}-${date}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <button
      type="button"
      onClick={download}
      disabled={rows.length === 0}
      className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 shadow-sm hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Download size={14} /> Export CSV
    </button>
  );
}
