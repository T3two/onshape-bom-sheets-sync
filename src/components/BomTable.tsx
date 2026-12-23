"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
} from "lucide-react";
import { BOM_COLUMNS, BomColumnDefinition, BomItem, BomResponse } from "@/lib/types";

interface BomTableProps {
  bom: BomResponse | null;
  loading: boolean;
  onRefresh: () => void;
  canRefresh: boolean;
}

type SortKey = BomColumnDefinition["key"];
type SortDir = "asc" | "desc";

function compareItems(a: BomItem, b: BomItem, key: SortKey, dir: SortDir): number {
  const factor = dir === "asc" ? 1 : -1;
  if (key === "quantity") {
    return (a.quantity - b.quantity) * factor;
  }
  const av = String(a[key] ?? "").trim();
  const bv = String(b[key] ?? "").trim();

  if (key === "itemNumber") {
    return av.localeCompare(bv, undefined, { numeric: true, sensitivity: "base" }) * factor;
  }
  if (!av && bv) return 1;
  if (av && !bv) return -1;
  return av.localeCompare(bv, undefined, { numeric: true, sensitivity: "base" }) * factor;
}

function escapeCsvCell(value: string | number | undefined): string {
  const str = value === undefined || value === null ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatRetrievedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function BomTable({ bom, loading, onRefresh, canRefresh }: BomTableProps) {
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("itemNumber");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [visibleKeys, setVisibleKeys] = useState<Set<SortKey>>(
    () => new Set(BOM_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key))
  );

  const visibleColumns = useMemo(
    () => BOM_COLUMNS.filter((c) => visibleKeys.has(c.key)),
    [visibleKeys]
  );

  const filteredItems = useMemo(() => {
    if (!bom) return [];
    const q = search.trim().toLowerCase();
    const list = q
      ? bom.items.filter((item) =>
          [
            item.itemNumber,
            item.partNumber,
            item.name,
            item.description,
            item.material,
            item.revision,
            item.vendor,
            item.partType,
          ]
            .filter(Boolean)
            .some((field) => String(field).toLowerCase().includes(q))
        )
      : bom.items;
    return [...list].sort((a, b) => compareItems(a, b, sortKey, sortDir));
  }, [bom, search, sortKey, sortDir]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function toggleColumn(key: SortKey) {
    setVisibleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        if (next.size <= 1) return prev; // Keep at least one column visible
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function handleExportCsv() {
    if (!bom) return;
    const headers = BOM_COLUMNS.map((c) => c.header);
    const rows = bom.items.map((item) =>
      BOM_COLUMNS.map((c) => escapeCsvCell(item[c.key])).join(",")
    );
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = (bom.assemblyName || "bom")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    a.download = `${safeName || "onshape-bom"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="rounded border border-line bg-surface">
      {/* Header & stats strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
            BOM Preview
          </h2>
          {bom && (
            <>
              <span className="h-3.5 w-px bg-line" />
              <span className="font-mono text-xs text-slate-700 tabular-nums">
                <strong>{bom.totalComponents}</strong> parts
              </span>
              <span className="font-mono text-xs text-slate-700 tabular-nums">
                <strong>{bom.totalQuantity}</strong> total qty
              </span>
              <span className="text-[11px] text-slate-500">
                Retrieved {formatRetrievedTime(bom.retrievedAt)}
              </span>
              {bom.isDemo && (
                <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                  SAMPLE DATA (DEV MODE)
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter parts..."
              disabled={!bom}
              className="h-8 w-44 rounded border border-line bg-surface-subtle pl-8 pr-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-accent focus:bg-surface focus:outline-none disabled:opacity-50 sm:w-52"
            />
          </div>

          {/* Column visibility menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColumnMenu((prev) => !prev)}
              disabled={!bom}
              className="flex h-8 items-center gap-1.5 rounded border border-line bg-surface px-2.5 text-xs font-medium text-slate-700 hover:bg-surface-subtle disabled:opacity-50"
            >
              <Columns3 className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden sm:inline">Columns</span>
            </button>
            {showColumnMenu && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setShowColumnMenu(false)}
                />
                <div className="absolute right-0 z-20 mt-1 w-44 rounded border border-line-strong bg-surface p-1.5 shadow-sm">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Visible Columns
                  </div>
                  {BOM_COLUMNS.map((col) => (
                    <label
                      key={col.key}
                      className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs text-slate-700 hover:bg-surface-subtle"
                    >
                      <input
                        type="checkbox"
                        checked={visibleKeys.has(col.key)}
                        onChange={() => toggleColumn(col.key)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-accent focus:ring-0"
                      />
                      <span>{col.header}</span>
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!bom || bom.items.length === 0}
            title="Download BOM as CSV"
            className="flex h-8 items-center gap-1.5 rounded border border-line bg-surface px-2.5 text-xs font-medium text-slate-700 hover:bg-surface-subtle disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-slate-500" />
            <span className="hidden sm:inline">CSV</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading || !canRefresh}
            className="flex h-8 items-center gap-1.5 rounded border border-line bg-surface px-2.5 text-xs font-medium text-slate-700 hover:bg-surface-subtle disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-slate-500 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh BOM</span>
          </button>
        </div>
      </div>

      {/* Table body */}
      {loading && !bom ? (
        <div className="flex items-center justify-center gap-2 px-4 py-16 text-xs text-slate-500">
          <RefreshCw className="h-4 w-4 animate-spin text-accent" />
          <span>Retrieving Bill of Materials from Onshape...</span>
        </div>
      ) : !bom ? (
        <div className="px-4 py-16 text-center">
          <p className="text-sm font-medium text-slate-700">No BOM loaded</p>
          <p className="mt-1 text-xs text-slate-500">
            Select an Onshape document, workspace or version, and assembly above to inspect its BOM.
          </p>
        </div>
      ) : bom.items.length === 0 ? (
        <div className="px-4 py-16 text-center">
          <p className="text-sm font-medium text-slate-700">
            This assembly BOM returned no components
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Confirm the assembly has unexcluded parts or subassemblies in Onshape.
          </p>
        </div>
      ) : (
        <div className="table-scroll max-h-[460px] overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-line-strong bg-surface-subtle">
              <tr>
                {visibleColumns.map((col) => {
                  const active = sortKey === col.key;
                  return (
                    <th
                      key={col.key}
                      className={`whitespace-nowrap px-3 py-2 font-semibold text-slate-600 ${
                        col.align === "right" ? "text-right" : "text-left"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 ${
                          col.align === "right" ? "flex-row-reverse" : ""
                        }`}
                      >
                        <span>{col.shortLabel}</span>
                        {active ? (
                          sortDir === "asc" ? (
                            <ArrowUp className="h-3 w-3 text-accent" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-accent" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300" />
                        )}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={visibleColumns.length}
                    className="px-3 py-10 text-center text-xs text-slate-500"
                  >
                    No components match &ldquo;{search}&rdquo;.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => (
                  <tr
                    key={item.stableKey}
                    className="bg-surface hover:bg-surface-subtle/80"
                  >
                    {visibleColumns.map((col) => {
                      if (col.key === "onshapeUrl") {
                        return (
                          <td
                            key={col.key}
                            className="whitespace-nowrap px-3 py-2 text-slate-600"
                          >
                            {item.onshapeUrl ? (
                              <a
                                href={item.onshapeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-accent hover:text-accent-hover hover:underline"
                              >
                                <span>Open</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        );
                      }

                      const rawValue = item[col.key];
                      const display =
                        rawValue !== undefined && rawValue !== null && rawValue !== ""
                          ? String(rawValue)
                          : null;

                      return (
                        <td
                          key={col.key}
                          className={`whitespace-nowrap px-3 py-2 ${
                            col.align === "right" ? "text-right tabular-nums" : "text-left"
                          } ${col.mono ? "font-mono text-[11.5px]" : ""} ${
                            col.key === "description" || col.key === "name"
                              ? "max-w-[320px] truncate text-slate-900"
                              : "text-slate-700"
                          }`}
                          title={display ?? undefined}
                        >
                          {display ?? <span className="text-slate-300">—</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {bom && search.trim() && (
        <div className="border-t border-line bg-surface-subtle px-4 py-1.5 text-[11px] text-slate-500">
          Showing {filteredItems.length} of {bom.items.length} components
        </div>
      )}
    </section>
  );
}
