"use client";

import { LogOut, RefreshCw } from "lucide-react";
import { AppStatusResponse } from "@/lib/types";

interface TopBarProps {
  status: AppStatusResponse | null;
  loadingStatus: boolean;
  onDisconnectOnshape: () => void;
  onDisconnectGoogle: () => void;
  onRefreshStatus: () => void;
}

function StatusDot({
  connected,
  configured,
}: {
  connected: boolean;
  configured: boolean;
}) {
  if (connected) {
    return <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />;
  }
  if (!configured) {
    return <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" />;
  }
  return <span className="h-2 w-2 rounded-full bg-slate-300 shrink-0" />;
}

export function TopBar({
  status,
  loadingStatus,
  onDisconnectOnshape,
  onDisconnectGoogle,
  onRefreshStatus,
}: TopBarProps) {
  const onshape = status?.onshape;
  const google = status?.google;

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded border border-slate-900 bg-slate-900 font-mono text-xs font-semibold tracking-tight text-white">
            BS
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold tracking-wide text-slate-900">
                BOM SYNC
              </h1>
              <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                Onshape → Sheets
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Engineering Bill of Materials Synchronization
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Onshape Connection Pill */}
          <div className="flex items-center gap-2 rounded border border-line bg-surface-subtle px-2.5 py-1.5 text-xs">
            <StatusDot
              connected={Boolean(onshape?.connected)}
              configured={Boolean(onshape?.configured)}
            />
            <span className="font-medium text-slate-700">Onshape</span>
            {onshape?.connected ? (
              <>
                <span className="hidden max-w-[150px] truncate text-slate-500 sm:inline">
                  {onshape.user?.name || onshape.user?.email || "Connected"}
                </span>
                <button
                  type="button"
                  onClick={onDisconnectOnshape}
                  title="Disconnect Onshape"
                  className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            ) : onshape?.configured ? (
              <a
                href="/api/auth/onshape/login"
                className="font-medium text-accent hover:text-accent-hover"
              >
                Connect
              </a>
            ) : (
              <span className="text-[11px] text-amber-700">Setup required</span>
            )}
          </div>

          {/* Google Connection Pill */}
          <div className="flex items-center gap-2 rounded border border-line bg-surface-subtle px-2.5 py-1.5 text-xs">
            <StatusDot
              connected={Boolean(google?.connected)}
              configured={Boolean(google?.configured)}
            />
            <span className="font-medium text-slate-700">Google</span>
            {google?.connected ? (
              <>
                <span className="hidden max-w-[160px] truncate text-slate-500 sm:inline">
                  {google.user?.email || google.user?.name || "Connected"}
                </span>
                <button
                  type="button"
                  onClick={onDisconnectGoogle}
                  title="Disconnect Google"
                  className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            ) : google?.configured ? (
              <a
                href="/api/auth/google/login"
                className="font-medium text-accent hover:text-accent-hover"
              >
                Connect
              </a>
            ) : (
              <span className="text-[11px] text-amber-700">Setup required</span>
            )}
          </div>

          <button
            type="button"
            onClick={onRefreshStatus}
            disabled={loadingStatus}
            title="Refresh connection status"
            className="flex h-8 w-8 items-center justify-center rounded border border-line bg-surface text-slate-500 hover:bg-surface-subtle hover:text-slate-800 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingStatus ? "animate-spin" : ""}`}
            />
          </button>
        </div>
      </div>
    </header>
  );
}
