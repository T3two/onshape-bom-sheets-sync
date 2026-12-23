"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings,
} from "lucide-react";
import {
  AppStatusResponse,
  BomResponse,
  GoogleSheetTab,
  GoogleSpreadsheetSummary,
  OnshapeDocument,
  OnshapeElement,
  OnshapeRef,
  SyncDiff,
  SyncHistoryEntry,
} from "@/lib/types";
import { BomTable } from "./BomTable";
import { SyncHistoryPanel } from "./SyncHistoryPanel";
import { SyncPreviewModal } from "./SyncPreviewModal";
import { TopBar } from "./TopBar";

const HISTORY_STORAGE_KEY = "bom_sync_history_v1";
const MAX_HISTORY_ITEMS = 25;

function loadHistory(): SyncHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistory(entries: SyncHistoryEntry[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_HISTORY_ITEMS))
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function readApiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof body?.error === "string"
        ? body.error
        : "The request failed. Please try again.";
    const err = new Error(message) as Error & { code?: string; status?: number };
    err.code = body?.code;
    err.status = res.status;
    throw err;
  }
  return body as T;
}

export function BomSyncWorkspace() {
  const [status, setStatus] = useState<AppStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Onshape selection state
  const [docSearch, setDocSearch] = useState("");
  const [documents, setDocuments] = useState<OnshapeDocument[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState("");

  const [refs, setRefs] = useState<OnshapeRef[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(false);
  const [selectedRefKey, setSelectedRefKey] = useState(""); // `${type}:${id}`

  const [assemblies, setAssemblies] = useState<OnshapeElement[]>([]);
  const [loadingAssemblies, setLoadingAssemblies] = useState(false);
  const [selectedAssemblyId, setSelectedAssemblyId] = useState("");

  const [bom, setBom] = useState<BomResponse | null>(null);
  const [bomTagPrefix, setBomTagPrefix] = useState("YYA#");
  const [loadingBom, setLoadingBom] = useState(false);
  const [onshapeError, setOnshapeError] = useState<string | null>(null);

  // Google Sheets state
  const [sheetMode, setSheetMode] = useState<"existing" | "create">("existing");
  const [spreadsheets, setSpreadsheets] = useState<GoogleSpreadsheetSummary[]>([]);
  const [loadingSheets, setLoadingSheets] = useState(false);
  const [sheetSearch, setSheetSearch] = useState("");
  const [selectedSpreadsheetId, setSelectedSpreadsheetId] = useState("");
  const [tabs, setTabs] = useState<GoogleSheetTab[]>([]);
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [selectedTabName, setSelectedTabName] = useState("");
  const [customTabName, setCustomTabName] = useState("");
  const [newSheetName, setNewSheetName] = useState("Robot BOM");
  const [newSheetTabName, setNewSheetTabName] = useState("BOM");
  const [creatingSheet, setCreatingSheet] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  // Sync preview & execution state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [syncDiff, setSyncDiff] = useState<SyncDiff | null>(null);
  const [syncExecuting, setSyncExecuting] = useState(false);
  const [syncModalError, setSyncModalError] = useState<string | null>(null);
  const [resolvedSpreadsheetName, setResolvedSpreadsheetName] = useState("");
  const [resolvedTabName, setResolvedTabName] = useState("");

  // History (non-sensitive sync metadata only)
  const [history, setHistory] = useState<SyncHistoryEntry[]>([]);

  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  const refreshStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const data = await readApiJson<AppStatusResponse>("/api/status");
      setStatus(data);
    } catch {
      setBannerError("Unable to load server configuration status.");
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    refreshStatus();

    const params = new URLSearchParams(window.location.search);
    const authError = params.get("auth_error");
    const connected = params.get("connected");
    if (authError) {
      setBannerError(authError);
    } else if (connected === "onshape") {
      setBannerSuccess("Connected to Onshape.");
    } else if (connected === "google") {
      setBannerSuccess("Connected to Google Sheets.");
    }
    if (authError || connected) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [refreshStatus]);

  const loadDocuments = useCallback(async (query?: string) => {
    setLoadingDocs(true);
    setOnshapeError(null);
    try {
      const qs = query?.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
      const data = await readApiJson<{ documents: OnshapeDocument[] }>(
        `/api/onshape/documents${qs}`
      );
      setDocuments(data.documents);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load Onshape documents.";
      setOnshapeError(msg);
      if ((err as { code?: string }).code === "ONSHAPE_AUTH_ERROR") {
        refreshStatus();
      }
    } finally {
      setLoadingDocs(false);
    }
  }, [refreshStatus]);

  const loadSpreadsheets = useCallback(async (query?: string) => {
    setLoadingSheets(true);
    setGoogleError(null);
    try {
      const qs = query?.trim() ? `?q=${encodeURIComponent(query.trim())}` : "";
      const data = await readApiJson<{ spreadsheets: GoogleSpreadsheetSummary[] }>(
        `/api/google/spreadsheets${qs}`
      );
      setSpreadsheets(data.spreadsheets);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load Google Sheets.";
      setGoogleError(msg);
      if ((err as { code?: string }).code === "GOOGLE_AUTH_ERROR") {
        refreshStatus();
      }
    } finally {
      setLoadingSheets(false);
    }
  }, [refreshStatus]);

  useEffect(() => {
    if (status?.onshape.connected) {
      loadDocuments();
    }
  }, [status?.onshape.connected, loadDocuments]);

  useEffect(() => {
    if (status?.google.connected) {
      loadSpreadsheets();
    }
  }, [status?.google.connected, loadSpreadsheets]);

  // Load workspaces & versions when document changes
  async function handleSelectDocument(did: string) {
    setSelectedDocId(did);
    setSelectedRefKey("");
    setRefs([]);
    setAssemblies([]);
    setSelectedAssemblyId("");
    setBom(null);
    setOnshapeError(null);

    if (!did) return;
    setLoadingRefs(true);
    try {
      const data = await readApiJson<{ refs: OnshapeRef[] }>(
        `/api/onshape/documents/${encodeURIComponent(did)}/refs`
      );
      setRefs(data.refs);
      const doc = documents.find((d) => d.id === did);
      const defaultWs =
        data.refs.find((r) => r.type === "w" && r.id === doc?.defaultWorkspace?.id) ??
        data.refs.find((r) => r.type === "w") ??
        data.refs[0];
      if (defaultWs) {
        const key = `${defaultWs.type}:${defaultWs.id}`;
        setSelectedRefKey(key);
        await loadAssembliesForRef(did, defaultWs.type, defaultWs.id);
      }
    } catch (err) {
      setOnshapeError(
        err instanceof Error ? err.message : "Unable to load workspaces or versions."
      );
      if ((err as { code?: string }).code === "ONSHAPE_AUTH_ERROR") {
        refreshStatus();
      }
    } finally {
      setLoadingRefs(false);
    }
  }

  async function loadAssembliesForRef(did: string, wvm: string, wvmId: string) {
    setLoadingAssemblies(true);
    setAssemblies([]);
    setSelectedAssemblyId("");
    setBom(null);
    setOnshapeError(null);
    try {
      const params = new URLSearchParams({ wvm, wvmId });
      const data = await readApiJson<{ assemblies: OnshapeElement[] }>(
        `/api/onshape/documents/${encodeURIComponent(did)}/assemblies?${params.toString()}`
      );
      setAssemblies(data.assemblies);
      if (data.assemblies.length === 1) {
        setSelectedAssemblyId(data.assemblies[0].id);
      }
    } catch (err) {
      setOnshapeError(
        err instanceof Error ? err.message : "Unable to load assemblies for this selection."
      );
      if ((err as { code?: string }).code === "ONSHAPE_AUTH_ERROR") {
        refreshStatus();
      }
    } finally {
      setLoadingAssemblies(false);
    }
  }

  function handleSelectRef(refKey: string) {
    setSelectedRefKey(refKey);
    if (!refKey || !selectedDocId) {
      setAssemblies([]);
      setSelectedAssemblyId("");
      setBom(null);
      return;
    }
    const [wvm, wvmId] = refKey.split(":");
    if (wvm && wvmId) {
      loadAssembliesForRef(selectedDocId, wvm, wvmId);
    }
  }

  const retrieveBom = useCallback(async () => {
    if (!selectedDocId || !selectedRefKey || !selectedAssemblyId) {
      setOnshapeError(
        "Select a document, workspace or version, and assembly before retrieving the BOM."
      );
      return;
    }

    const [wvm, wvmId] = selectedRefKey.split(":");
    const doc = documents.find((d) => d.id === selectedDocId);
    const refObj = refs.find((r) => `${r.type}:${r.id}` === selectedRefKey);
    const asm = assemblies.find((a) => a.id === selectedAssemblyId);

    setLoadingBom(true);
    setOnshapeError(null);
    setBannerSuccess(null);

    try {
      const params = new URLSearchParams({
        did: selectedDocId,
        documentName: doc?.name ?? "Onshape Document",
        wvm,
        wvmId,
        refName: refObj?.name ?? "",
        eid: selectedAssemblyId,
        assemblyName: asm?.name ?? "Assembly",
      });

      const data = await readApiJson<BomResponse>(
        `/api/onshape/bom?${params.toString()}`
      );
      setBom(data);
    } catch (err) {
      setOnshapeError(
        err instanceof Error
          ? err.message
          : "Unable to retrieve BOM for this assembly."
      );
      if ((err as { code?: string }).code === "ONSHAPE_AUTH_ERROR") {
        refreshStatus();
      }
    } finally {
      setLoadingBom(false);
    }
  }, [selectedDocId, selectedRefKey, selectedAssemblyId, documents, refs, assemblies, refreshStatus]);

  async function handleLoadDemoBom() {
    setLoadingBom(true);
    setOnshapeError(null);
    try {
      const data = await readApiJson<BomResponse>("/api/demo/bom");
      setBom(data);
    } catch (err) {
      setOnshapeError(err instanceof Error ? err.message : "Sample BOM unavailable.");
    } finally {
      setLoadingBom(false);
    }
  }

  async function handleSelectSpreadsheet(id: string) {
    setSelectedSpreadsheetId(id);
    setTabs([]);
    setSelectedTabName("");
    setCustomTabName("");
    setGoogleError(null);
    if (!id) return;

    setLoadingTabs(true);
    try {
      const data = await readApiJson<{
        title: string;
        spreadsheetUrl?: string;
        tabs: GoogleSheetTab[];
      }>(`/api/google/spreadsheets/${encodeURIComponent(id)}/tabs`);
      setTabs(data.tabs);
      if (data.tabs.length > 0) {
        const bomTab = data.tabs.find((t) => t.title.toLowerCase() === "bom");
        setSelectedTabName((bomTab ?? data.tabs[0]).title);
      }
    } catch (err) {
      setGoogleError(
        err instanceof Error
          ? err.message
          : "Unable to read tabs for this spreadsheet."
      );
      if ((err as { code?: string }).code === "GOOGLE_AUTH_ERROR") {
        refreshStatus();
      }
    } finally {
      setLoadingTabs(false);
    }
  }

  async function handleCreateSpreadsheet() {
    const title = newSheetName.trim();
    const tabName = newSheetTabName.trim() || "BOM";
    if (!title) {
      setGoogleError("Enter a name for the new Google Sheet.");
      return;
    }

    setCreatingSheet(true);
    setGoogleError(null);
    setBannerSuccess(null);

    try {
      const data = await readApiJson<{
        spreadsheet: GoogleSpreadsheetSummary;
        tab: GoogleSheetTab;
      }>("/api/google/spreadsheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, tabName }),
      });

      setSpreadsheets((prev) => [data.spreadsheet, ...prev]);
      setSelectedSpreadsheetId(data.spreadsheet.id);
      setTabs([data.tab]);
      setSelectedTabName(data.tab.title);
      setCustomTabName("");
      setSheetMode("existing");
      setBannerSuccess(`Created spreadsheet "${data.spreadsheet.name}".`);
    } catch (err) {
      setGoogleError(
        err instanceof Error ? err.message : "Unable to create spreadsheet."
      );
      if ((err as { code?: string }).code === "GOOGLE_AUTH_ERROR") {
        refreshStatus();
      }
    } finally {
      setCreatingSheet(false);
    }
  }

  const effectiveTabName = customTabName.trim() || selectedTabName.trim();
  const normalizedTagPrefix = bomTagPrefix.trim().toLowerCase();
  const filteredBom = useMemo<BomResponse | null>(() => {
    if (!bom) return null;
    if (!normalizedTagPrefix) return bom;
    const items = bom.items.filter((item) => {
      const name = item.name?.trim().toLowerCase() ?? "";
      const partNumber = item.partNumber?.trim().toLowerCase() ?? "";
      return name.startsWith(normalizedTagPrefix) || partNumber.startsWith(normalizedTagPrefix);
    });
    return {
      ...bom,
      items,
      totalComponents: items.length,
      totalQuantity: Number(items.reduce((sum, item) => sum + item.quantity, 0).toFixed(4)),
    };
  }, [bom, normalizedTagPrefix]);
  const canPreviewSync = Boolean(
    filteredBom &&
      filteredBom.items.length > 0 &&
      status?.google.connected &&
      selectedSpreadsheetId &&
      effectiveTabName
  );

  async function handleOpenSyncPreview() {
    if (!filteredBom) {
      setBannerError("Retrieve an assembly BOM before syncing.");
      return;
    }
    if (!selectedSpreadsheetId || !effectiveTabName) {
      setGoogleError("Select a destination Google Sheet and worksheet tab.");
      return;
    }

    setPreviewLoading(true);
    setGoogleError(null);
    setSyncModalError(null);

    try {
      const data = await readApiJson<{
        diff: SyncDiff;
        spreadsheetTitle: string;
        tabName: string;
      }>("/api/sync/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spreadsheetId: selectedSpreadsheetId,
          tabName: effectiveTabName,
          items: filteredBom.items,
        }),
      });

      setSyncDiff(data.diff);
      setResolvedSpreadsheetName(data.spreadsheetTitle);
      setResolvedTabName(data.tabName);
      setPreviewOpen(true);
    } catch (err) {
      setGoogleError(
        err instanceof Error
          ? err.message
          : "Unable to compare BOM with the selected Google Sheet."
      );
      if ((err as { code?: string }).code === "GOOGLE_AUTH_ERROR") {
        refreshStatus();
      }
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleConfirmSync() {
    if (!filteredBom || !selectedSpreadsheetId || !effectiveTabName) return;

    setSyncExecuting(true);
    setSyncModalError(null);

    try {
      const data = await readApiJson<{
        ok: boolean;
        syncedAt: string;
        spreadsheetUrl?: string;
        tabName: string;
        historyEntry: SyncHistoryEntry;
      }>("/api/sync/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spreadsheetId: selectedSpreadsheetId,
          tabName: resolvedTabName || effectiveTabName,
          documentName: filteredBom.documentName,
          assemblyName: filteredBom.assemblyName,
          items: filteredBom.items,
        }),
      });

      setHistory((prev) => {
        const next = [data.historyEntry, ...prev].slice(0, MAX_HISTORY_ITEMS);
        saveHistory(next);
        return next;
      });
      setPreviewOpen(false);
      setSyncDiff(null);
      setBannerSuccess(
        `Synced ${filteredBom.items.length} parts to "${resolvedSpreadsheetName || "Google Sheet"}" / ${data.tabName}.`
      );

      // Refresh tabs list if a new tab was auto-created
      if (customTabName.trim()) {
        setSelectedTabName(data.tabName);
        setCustomTabName("");
        handleSelectSpreadsheet(selectedSpreadsheetId);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to sync changes to Google Sheets.";
      setSyncModalError(msg);
      if ((err as { code?: string }).code === "GOOGLE_AUTH_ERROR") {
        refreshStatus();
      }
    } finally {
      setSyncExecuting(false);
    }
  }

  async function handleDisconnectOnshape() {
    await fetch("/api/auth/onshape/logout", { method: "POST" });
    setDocuments([]);
    setRefs([]);
    setAssemblies([]);
    setSelectedDocId("");
    setSelectedRefKey("");
    setSelectedAssemblyId("");
    setBom(null);
    await refreshStatus();
  }

  async function handleDisconnectGoogle() {
    await fetch("/api/auth/google/logout", { method: "POST" });
    setSpreadsheets([]);
    setSelectedSpreadsheetId("");
    setTabs([]);
    setSelectedTabName("");
    setCustomTabName("");
    await refreshStatus();
  }

  const missingConfig =
    status && (!status.onshape.configured || !status.google.configured);
  const selectedSpreadsheet = spreadsheets.find((s) => s.id === selectedSpreadsheetId);

  return (
    <div className="min-h-screen bg-surface-subtle text-slate-900">
      <TopBar
        status={status}
        loadingStatus={loadingStatus}
        onDisconnectOnshape={handleDisconnectOnshape}
        onDisconnectGoogle={handleDisconnectGoogle}
        onRefreshStatus={refreshStatus}
      />

      <main className="mx-auto max-w-[1400px] space-y-4 px-4 py-5 sm:px-6">
        {/* Notifications */}
        {bannerError && (
          <div className="flex items-start justify-between gap-3 rounded border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{bannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              className="text-rose-600 hover:text-rose-900"
            >
              Dismiss
            </button>
          </div>
        )}

        {bannerSuccess && (
          <div className="flex items-start justify-between gap-3 rounded border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{bannerSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerSuccess(null)}
              className="text-emerald-700 hover:text-emerald-950"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* OAuth Setup Notice (shown only when env vars are missing) */}
        {missingConfig && (
          <div className="rounded border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <Settings className="h-3.5 w-3.5" />
                  <span>OAuth credentials not yet configured</span>
                </div>
                <p className="text-amber-800">
                  Add your credentials to <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">.env.local</code>{" "}
                  (see <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">.env.example</code> and{" "}
                  <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">README.md</code>) and restart the server to enable live OAuth connections.
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5 font-mono text-[11px] text-amber-900/90">
                  {status.onshape.missingEnvVars.length > 0 && (
                    <span>Missing Onshape: {status.onshape.missingEnvVars.join(", ")}</span>
                  )}
                  {status.google.missingEnvVars.length > 0 && (
                    <span>Missing Google: {status.google.missingEnvVars.join(", ")}</span>
                  )}
                </div>
              </div>
              {status.demoModeAllowed && (
                <button
                  type="button"
                  onClick={handleLoadDemoBom}
                  className="shrink-0 rounded border border-amber-300 bg-surface px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                >
                  Load Sample BOM (Dev Only)
                </button>
              )}
            </div>
          </div>
        )}

        {/* Step 1: Onshape Assembly Selection */}
        <section className="rounded border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-slate-500" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                1. Onshape Assembly
              </h2>
            </div>
            {bom?.sourceUrl && !bom.isDemo && (
              <a
                href={bom.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
              >
                <span>Open assembly in Onshape</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div className="p-4">
            {!status?.onshape.connected ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-dashed border-line-strong bg-surface-subtle px-4 py-4">
                <div>
                  <p className="text-xs font-medium text-slate-800">
                    Connect your Onshape account
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Uses read-only OAuth2 (<code className="font-mono">OAuth2Read</code>) to list accessible documents, workspaces, versions, and assembly BOMs.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {status?.onshape.configured ? (
                    <a
                      href="/api/auth/onshape/login"
                      className="inline-flex h-8 items-center rounded bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Connect Onshape
                    </a>
                  ) : (
                    <span className="rounded border border-line bg-surface px-3 py-1.5 text-[11px] text-slate-500">
                      Configure Onshape env vars to connect
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Search documents */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={docSearch}
                      onChange={(e) => setDocSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") loadDocuments(docSearch);
                      }}
                      placeholder="Search Onshape documents..."
                      className="h-8 w-full rounded border border-line bg-surface-subtle pl-8 pr-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-accent focus:bg-surface focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => loadDocuments(docSearch)}
                    disabled={loadingDocs}
                    className="inline-flex h-8 items-center gap-1.5 rounded border border-line bg-surface px-3 text-xs font-medium text-slate-700 hover:bg-surface-subtle disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-slate-500 ${loadingDocs ? "animate-spin" : ""}`}
                    />
                    <span>Search</span>
                  </button>
                </div>

                {/* Cascading selectors */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="onshape-doc"
                      className="mb-1 block text-[11px] font-medium text-slate-600"
                    >
                      Document
                    </label>
                    <select
                      id="onshape-doc"
                      value={selectedDocId}
                      onChange={(e) => handleSelectDocument(e.target.value)}
                      disabled={loadingDocs}
                      className="h-9 w-full rounded border border-line bg-surface px-2.5 text-xs text-slate-900 focus:border-accent focus:outline-none disabled:bg-surface-subtle"
                    >
                      <option value="">
                        {loadingDocs ? "Loading documents..." : "Select a document..."}
                      </option>
                      {documents.map((doc) => (
                        <option key={doc.id} value={doc.id}>
                          {doc.name}
                          {doc.ownerName ? ` — ${doc.ownerName}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label
                      htmlFor="onshape-ref"
                      className="mb-1 block text-[11px] font-medium text-slate-600"
                    >
                      Workspace / Version
                    </label>
                    <select
                      id="onshape-ref"
                      value={selectedRefKey}
                      onChange={(e) => handleSelectRef(e.target.value)}
                      disabled={!selectedDocId || loadingRefs}
                      className="h-9 w-full rounded border border-line bg-surface px-2.5 text-xs text-slate-900 focus:border-accent focus:outline-none disabled:bg-surface-subtle"
                    >
                      <option value="">
                        {loadingRefs ? "Loading..." : "Select ref..."}
                      </option>
                      {refs.some((r) => r.type === "w") && (
                        <optgroup label="Workspaces">
                          {refs
                            .filter((r) => r.type === "w")
                            .map((r) => (
                              <option key={`w:${r.id}`} value={`w:${r.id}`}>
                                {r.name}
                              </option>
                            ))}
                        </optgroup>
                      )}
                      {refs.some((r) => r.type === "v") && (
                        <optgroup label="Versions">
                          {refs
                            .filter((r) => r.type === "v")
                            .map((r) => (
                              <option key={`v:${r.id}`} value={`v:${r.id}`}>
                                {r.name}
                              </option>
                            ))}
                        </optgroup>
                      )}
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <label
                      htmlFor="onshape-asm"
                      className="mb-1 block text-[11px] font-medium text-slate-600"
                    >
                      Assembly
                    </label>
                    <select
                      id="onshape-asm"
                      value={selectedAssemblyId}
                      onChange={(e) => setSelectedAssemblyId(e.target.value)}
                      disabled={!selectedRefKey || loadingAssemblies}
                      className="h-9 w-full rounded border border-line bg-surface px-2.5 text-xs text-slate-900 focus:border-accent focus:outline-none disabled:bg-surface-subtle"
                    >
                      <option value="">
                        {loadingAssemblies
                          ? "Loading..."
                          : assemblies.length === 0 && selectedRefKey
                          ? "No assemblies"
                          : "Select assembly..."}
                      </option>
                      {assemblies.map((asm) => (
                        <option key={asm.id} value={asm.id}>
                          {asm.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end md:col-span-2">
                    <button
                      type="button"
                      onClick={retrieveBom}
                      disabled={!selectedAssemblyId || loadingBom}
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
                    >
                      {loadingBom && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Retrieve BOM</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {onshapeError && (
              <div className="mt-3 flex items-start gap-2 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{onshapeError}</span>
              </div>
            )}
          </div>
        </section>

        {/* Step 2: BOM Preview Table */}
        {bom && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-surface px-3 py-2">
            <div className="text-[11px] text-slate-500">
              <span className="font-medium text-slate-700">Part tag filter</span>
              <span className="ml-2">Only parts whose name or part number starts with this prefix are included in the preview and sync.</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                aria-label="Part tag prefix"
                value={bomTagPrefix}
                onChange={(e) => setBomTagPrefix(e.target.value)}
                placeholder="YYA#"
                className="h-8 w-28 rounded border border-line bg-surface px-2 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setBomTagPrefix("")}
                className="h-8 rounded border border-line bg-surface px-2.5 text-[11px] font-medium text-slate-600 hover:bg-surface-subtle"
              >
                Show all
              </button>
            </div>
          </div>
        )}
        <BomTable
          bom={filteredBom}
          loading={loadingBom}
          onRefresh={bom?.isDemo ? handleLoadDemoBom : retrieveBom}
          canRefresh={Boolean(bom?.isDemo || selectedAssemblyId)}
        />

        {/* Step 3: Google Sheets Destination & Sync */}
        <section className="rounded border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-slate-500" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                2. Google Sheets Destination
              </h2>
            </div>
            {selectedSpreadsheet?.webViewLink && (
              <a
                href={selectedSpreadsheet.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
              >
                <span>Open spreadsheet</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div className="p-4">
            {!status?.google.connected ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-dashed border-line-strong bg-surface-subtle px-4 py-4">
                <div>
                  <p className="text-xs font-medium text-slate-800">
                    Connect your Google account
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Requests minimal permissions to list spreadsheets, create a sheet, and update BOM rows cleanly.
                  </p>
                </div>
                <div>
                  {status?.google.configured ? (
                    <a
                      href="/api/auth/google/login"
                      className="inline-flex h-8 items-center rounded bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-hover"
                    >
                      Connect Google Sheets
                    </a>
                  ) : (
                    <span className="rounded border border-line bg-surface px-3 py-1.5 text-[11px] text-slate-500">
                      Configure Google env vars to connect
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Mode toggle */}
                <div className="inline-flex rounded border border-line bg-surface-subtle p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setSheetMode("existing")}
                    className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1 font-medium ${
                      sheetMode === "existing"
                        ? "bg-surface text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Select Existing Sheet</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSheetMode("create")}
                    className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1 font-medium ${
                      sheetMode === "create"
                        ? "bg-surface text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create New Sheet</span>
                  </button>
                </div>

                {sheetMode === "existing" ? (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                    <div className="md:col-span-5">
                      <label
                        htmlFor="google-sheet"
                        className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-600"
                      >
                        <span>Spreadsheet</span>
                        <button
                          type="button"
                          onClick={() => loadSpreadsheets(sheetSearch)}
                          disabled={loadingSheets}
                          className="inline-flex items-center gap-1 text-[10px] font-normal text-accent hover:underline"
                        >
                          <RefreshCw
                            className={`h-2.5 w-2.5 ${loadingSheets ? "animate-spin" : ""}`}
                          />
                          <span>Refresh</span>
                        </button>
                      </label>
                      <div className="flex gap-2">
                        <select
                          id="google-sheet"
                          value={selectedSpreadsheetId}
                          onChange={(e) => handleSelectSpreadsheet(e.target.value)}
                          disabled={loadingSheets}
                          className="h-9 w-full rounded border border-line bg-surface px-2.5 text-xs text-slate-900 focus:border-accent focus:outline-none disabled:bg-surface-subtle"
                        >
                          <option value="">
                            {loadingSheets
                              ? "Loading spreadsheets..."
                              : spreadsheets.length === 0
                              ? "No spreadsheets found"
                              : "Select a Google Sheet..."}
                          </option>
                          {spreadsheets.map((sheet) => (
                            <option key={sheet.id} value={sheet.id}>
                              {sheet.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="md:col-span-3">
                      <label
                        htmlFor="google-tab"
                        className="mb-1 block text-[11px] font-medium text-slate-600"
                      >
                        Worksheet / Tab
                      </label>
                      <select
                        id="google-tab"
                        value={selectedTabName}
                        onChange={(e) => {
                          setSelectedTabName(e.target.value);
                          setCustomTabName("");
                        }}
                        disabled={!selectedSpreadsheetId || loadingTabs}
                        className="h-9 w-full rounded border border-line bg-surface px-2.5 text-xs text-slate-900 focus:border-accent focus:outline-none disabled:bg-surface-subtle"
                      >
                        <option value="">
                          {loadingTabs ? "Loading tabs..." : "Select tab..."}
                        </option>
                        {tabs.map((tab) => (
                          <option key={tab.sheetId} value={tab.title}>
                            {tab.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <label
                        htmlFor="google-custom-tab"
                        className="mb-1 block text-[11px] font-medium text-slate-600"
                      >
                        Or new tab name
                      </label>
                      <input
                        id="google-custom-tab"
                        type="text"
                        value={customTabName}
                        onChange={(e) => setCustomTabName(e.target.value)}
                        placeholder="e.g. Drivetrain BOM"
                        disabled={!selectedSpreadsheetId}
                        className="h-9 w-full rounded border border-line bg-surface px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none disabled:bg-surface-subtle"
                      />
                    </div>

                    <div className="flex items-end md:col-span-2">
                      <button
                        type="button"
                        onClick={handleOpenSyncPreview}
                        disabled={!canPreviewSync || previewLoading}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover disabled:bg-slate-300 disabled:text-slate-600"
                      >
                        {previewLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>Sync to Sheets</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                    <div className="md:col-span-6">
                      <label
                        htmlFor="new-sheet-name"
                        className="mb-1 block text-[11px] font-medium text-slate-600"
                      >
                        New Spreadsheet Name
                      </label>
                      <input
                        id="new-sheet-name"
                        type="text"
                        value={newSheetName}
                        onChange={(e) => setNewSheetName(e.target.value)}
                        placeholder="Robot BOM"
                        className="h-9 w-full rounded border border-line bg-surface px-2.5 text-xs text-slate-900 focus:border-accent focus:outline-none"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label
                        htmlFor="new-sheet-tab"
                        className="mb-1 block text-[11px] font-medium text-slate-600"
                      >
                        Initial Tab Name
                      </label>
                      <input
                        id="new-sheet-tab"
                        type="text"
                        value={newSheetTabName}
                        onChange={(e) => setNewSheetTabName(e.target.value)}
                        placeholder="BOM"
                        className="h-9 w-full rounded border border-line bg-surface px-2.5 text-xs text-slate-900 focus:border-accent focus:outline-none"
                      />
                    </div>
                    <div className="flex items-end md:col-span-3">
                      <button
                        type="button"
                        onClick={handleCreateSpreadsheet}
                        disabled={creatingSheet || !newSheetName.trim()}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
                      >
                        {creatingSheet ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        <span>Create Google Sheet</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Search filter for existing sheets */}
                {sheetMode === "existing" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={sheetSearch}
                        onChange={(e) => setSheetSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") loadSpreadsheets(sheetSearch);
                        }}
                        placeholder="Filter sheets by name..."
                        className="h-7 w-56 rounded border border-line bg-surface-subtle px-2.5 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-accent focus:bg-surface focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => loadSpreadsheets(sheetSearch)}
                        className="h-7 rounded border border-line bg-surface px-2.5 text-[11px] font-medium text-slate-600 hover:bg-surface-subtle"
                      >
                        Find
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Existing rows are matched &amp; updated intelligently — never duplicated.
                    </p>
                  </div>
                )}
              </div>
            )}

            {googleError && (
              <div className="mt-3 flex items-start gap-2 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{googleError}</span>
              </div>
            )}
          </div>
        </section>

        {/* Sync Status & History */}
        <SyncHistoryPanel history={history} />
      </main>

      <SyncPreviewModal
        open={previewOpen}
        diff={syncDiff}
        spreadsheetName={resolvedSpreadsheetName || selectedSpreadsheet?.name || "Google Sheet"}
        tabName={resolvedTabName || effectiveTabName}
        executing={syncExecuting}
        error={syncModalError}
        onCancel={() => {
          if (!syncExecuting) {
            setPreviewOpen(false);
            setSyncModalError(null);
          }
        }}
        onConfirm={handleConfirmSync}
      />
    </div>
  );
}
