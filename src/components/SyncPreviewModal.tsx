"use client";

import { AlertCircle, CheckCircle2, Loader2, X } from "lucide-react";
import { SyncDiff } from "@/lib/types";

interface SyncPreviewModalProps {
  open: boolean;
  diff: SyncDiff | null;
  spreadsheetName: string;
  tabName: string;
  executing: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function SyncPreviewModal({
  open,
  diff,
  spreadsheetName,
  tabName,
  executing,
  error,
  onCancel,
  onConfirm,
}: SyncPreviewModalProps) {
  if (!open || !diff) return null;

  const { addedCount, modifiedCount, removedCount, unchangedCount } = diff.summary;
  const hasChanges = addedCount > 0 || modifiedCount > 0 || removedCount > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-preview-title"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded border border-line-strong bg-surface shadow-lg">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-line px-5 py-4">
          <div>
            <h3
              id="sync-preview-title"
              className="text-xs font-semibold uppercase tracking-wider text-slate-900"
            >
              Sync Preview
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Destination:{" "}
              <span className="font-medium text-slate-800">{spreadsheetName}</span>
              {" / "}
              <span className="font-mono text-slate-800">{tabName}</span>
              {diff.isInitialSync && (
                <span className="ml-2 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                  Initial Sync
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={executing}
            className="rounded p-1 text-slate-400 hover:bg-surface-muted hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-4 gap-px border-b border-line bg-line">
          <div className="bg-surface px-4 py-3">
            <div className="font-mono text-lg font-semibold text-emerald-700 tabular-nums">
              {addedCount}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Added</div>
          </div>
          <div className="bg-surface px-4 py-3">
            <div className="font-mono text-lg font-semibold text-amber-700 tabular-nums">
              {modifiedCount}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Modified</div>
          </div>
          <div className="bg-surface px-4 py-3">
            <div className="font-mono text-lg font-semibold text-rose-700 tabular-nums">
              {removedCount}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Removed</div>
          </div>
          <div className="bg-surface px-4 py-3">
            <div className="font-mono text-lg font-semibold text-slate-700 tabular-nums">
              {unchangedCount}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Unchanged</div>
          </div>
        </div>

        {/* Diff details */}
        <div className="table-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
          {error && (
            <div className="flex items-start gap-2 rounded border border-rose-200 bg-rose-50 px-3 py-2.5 text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {diff.preservedExtraColumns.length > 0 && (
            <div className="rounded border border-blue-200 bg-accent-soft px-3 py-2 text-[11px] text-blue-900">
              Preserving custom columns:{" "}
              <span className="font-mono font-medium">
                {diff.preservedExtraColumns.join(", ")}
              </span>
            </div>
          )}

          {diff.preservedBottomRowCount > 0 && (
            <div className="rounded border border-blue-200 bg-accent-soft px-3 py-2 text-[11px] text-blue-900">
              Preserving {diff.preservedBottomRowCount} unrelated row
              {diff.preservedBottomRowCount === 1 ? "" : "s"} below the BOM table.
            </div>
          )}

          {!hasChanges && (
            <div className="flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-3 text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                The Google Sheet is already up to date with this assembly BOM. Clicking{" "}
                <strong>Sync Changes</strong> will refresh metadata and formatting.
              </span>
            </div>
          )}

          {diff.added.length > 0 && (
            <div>
              <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                Added ({diff.added.length})
              </h4>
              <div className="divide-y divide-line rounded border border-emerald-200/80 bg-emerald-50/40">
                {diff.added.map((item) => (
                  <div
                    key={item.stableKey}
                    className="flex items-center justify-between gap-3 px-3 py-1.5"
                  >
                    <div className="min-w-0 truncate">
                      <span className="mr-1.5 font-mono font-semibold text-emerald-700">
                        +
                      </span>
                      {item.partNumber && (
                        <span className="mr-2 font-mono text-slate-700">
                          {item.partNumber}
                        </span>
                      )}
                      <span className="text-slate-900">
                        {item.description || item.name}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-600 tabular-nums">
                      Qty {item.quantity}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {diff.modified.length > 0 && (
            <div>
              <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-amber-700">
                Modified ({diff.modified.length})
              </h4>
              <div className="divide-y divide-line rounded border border-amber-200/80 bg-amber-50/40">
                {diff.modified.map((mod) => (
                  <div key={mod.incoming.stableKey} className="px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 truncate">
                        <span className="mr-1.5 font-mono font-semibold text-amber-700">
                          ~
                        </span>
                        {mod.incoming.partNumber && (
                          <span className="mr-2 font-mono text-slate-700">
                            {mod.incoming.partNumber}
                          </span>
                        )}
                        <span className="font-medium text-slate-900">
                          {mod.incoming.description || mod.incoming.name}
                        </span>
                      </div>
                      <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-slate-500 border border-line">
                        matched by {mod.matchStrategy.replace(/_/g, " ")}
                      </span>
                    </div>
                    <div className="mt-1.5 space-y-1 pl-4">
                      {mod.changes.map((c) => (
                        <div
                          key={c.field}
                          className="flex flex-wrap items-baseline gap-1.5 text-[11px]"
                        >
                          <span className="font-medium text-slate-600">{c.label}:</span>
                          <span className="rounded bg-rose-50 px-1 font-mono text-rose-700 line-through">
                            {c.before}
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="rounded bg-emerald-50 px-1 font-mono font-medium text-emerald-700">
                            {c.after}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {diff.removed.length > 0 && (
            <div>
              <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-rose-700">
                Removed ({diff.removed.length})
              </h4>
              <div className="divide-y divide-line rounded border border-rose-200/80 bg-rose-50/40">
                {diff.removed.map((rem) => (
                  <div
                    key={`${rem.sheetRowNumber}-${rem.item.stableKey}`}
                    className="flex items-center justify-between gap-3 px-3 py-1.5"
                  >
                    <div className="min-w-0 truncate">
                      <span className="mr-1.5 font-mono font-semibold text-rose-700">
                        -
                      </span>
                      {rem.item.partNumber && (
                        <span className="mr-2 font-mono text-slate-700">
                          {rem.item.partNumber}
                        </span>
                      )}
                      <span className="text-slate-900">
                        {rem.item.description || rem.item.name}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-500">
                      Row {rem.sheetRowNumber}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-line bg-surface-subtle px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={executing}
            className="h-9 rounded border border-line-strong bg-surface px-4 text-xs font-medium text-slate-700 hover:bg-surface-muted disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={executing}
            className="inline-flex h-9 items-center gap-2 rounded bg-accent px-4 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {executing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{executing ? "Syncing..." : "Sync Changes"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
