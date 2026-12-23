"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  XCircle,
} from "lucide-react";
import { SyncHistoryEntry } from "@/lib/types";

interface SyncHistoryPanelProps {
  history: SyncHistoryEntry[];
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function SyncHistoryPanel({ history }: SyncHistoryPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const latest = history[0] ?? null;

  if (!latest) {
    return (
      <section className="rounded border border-line bg-surface px-4 py-3 text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <Clock className="h-3.5 w-3.5 text-slate-400" />
          <span>No syncs recorded in this browser yet.</span>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded border border-line bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Last Sync
            </div>
            <div className="mt-0.5 text-xs font-medium text-slate-900">
              {formatDateTime(latest.timestamp)}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Status
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs font-medium">
              {latest.status === "success" ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Synced successfully</span>
                </>
              ) : (
                <>
                  <XCircle className="h-3.5 w-3.5 text-rose-600" />
                  <span className="text-rose-700">Sync failed</span>
                </>
              )}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Changes
            </div>
            <div className="mt-0.5 flex items-center gap-2.5 font-mono text-xs tabular-nums">
              <span className="text-emerald-700">{latest.addedCount} added</span>
              <span className="text-amber-700">{latest.modifiedCount} modified</span>
              <span className="text-rose-700">{latest.removedCount} removed</span>
            </div>
          </div>

          {latest.spreadsheetUrl && (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Sheet
              </div>
              <a
                href={latest.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-accent hover:text-accent-hover hover:underline"
              >
                <span>
                  {latest.spreadsheetName} / {latest.tabName}
                </span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>

        {history.length > 1 && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
            <span>History ({history.length})</span>
          </button>
        )}
      </div>

      {expanded && history.length > 1 && (
        <div className="border-t border-line divide-y divide-line">
          {history.slice(1).map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 bg-surface-subtle/50 px-4 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-3">
                {entry.status === "success" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-rose-600" />
                )}
                <span className="font-medium text-slate-800">
                  {entry.assemblyName}
                </span>
                <span className="text-slate-400">→</span>
                <span className="text-slate-700">
                  {entry.spreadsheetName} /{" "}
                  <span className="font-mono">{entry.tabName}</span>
                </span>
              </div>
              <div className="flex items-center gap-3 font-mono text-[11px] text-slate-600 tabular-nums">
                <span>+{entry.addedCount}</span>
                <span>~{entry.modifiedCount}</span>
                <span>-{entry.removedCount}</span>
                <span className="font-sans text-slate-400">
                  {formatDateTime(entry.timestamp)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
