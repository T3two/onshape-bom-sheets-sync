import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AppError, toSafeErrorPayload } from "@/lib/errors";
import {
  ensureSpreadsheetTab,
  readSheetValues,
  writeAndFormatSheet,
} from "@/lib/google";
import {
  clearOAuthSessionCookie,
  readOAuthSession,
  setOAuthSessionCookie,
} from "@/lib/session";
import {
  buildHumanChangeSummary,
  buildSyncedSheetValues,
  computeSyncDiff,
} from "@/lib/sync-engine";
import { BomItem, SyncHistoryEntry } from "@/lib/types";

export const dynamic = "force-dynamic";

const bomItemSchema: z.ZodType<BomItem> = z.object({
  stableKey: z.string().min(1),
  sourceId: z.string().optional(),
  itemNumber: z.string(),
  partNumber: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  quantity: z.number().finite().nonnegative(),
  material: z.string().optional(),
  revision: z.string().optional(),
  mass: z.string().optional(),
  vendor: z.string().optional(),
  partType: z.string().optional(),
  onshapeUrl: z.string().optional(),
});

const executeSchema = z.object({
  spreadsheetId: z.string().min(1, "Select a destination Google Sheet."),
  tabName: z.string().trim().min(1, "Select or enter a worksheet tab.").max(100),
  documentName: z.string().trim().min(1).max(200),
  assemblyName: z.string().trim().min(1).max(200),
  items: z.array(bomItemSchema).min(0),
});

export async function POST(request: NextRequest) {
  try {
    let session = await readOAuthSession("google");
    if (!session) {
      throw new AppError(
        "Google connection failed. Please reconnect your Google account.",
        401,
        "GOOGLE_AUTH_ERROR"
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsedBody = executeSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      throw new AppError(
        parsedBody.error.issues[0]?.message ?? "Invalid sync request.",
        400,
        "VALIDATION_ERROR"
      );
    }

    const { spreadsheetId, tabName, documentName, assemblyName, items } =
      parsedBody.data;
    let didRefresh = false;

    const tabInfo = await ensureSpreadsheetTab(session, spreadsheetId, tabName);
    session = tabInfo.session;
    didRefresh = didRefresh || tabInfo.didRefresh;

    const readRes = await readSheetValues(session, spreadsheetId, tabInfo.tab.title);
    session = readRes.session;
    didRefresh = didRefresh || readRes.didRefresh;

    const previousRowCount = readRes.values.length;
    const previousColCount = readRes.values.reduce(
      (max, row) => Math.max(max, row.length),
      0
    );

    // Recompute diff server-side right before writing to prevent stale writes
    const { diff, parsed } = computeSyncDiff(items, readRes.values);
    const syncedAtIso = new Date().toISOString();

    const sheetPayload = buildSyncedSheetValues({
      incomingItems: items,
      parsed,
      diff,
      documentName,
      assemblyName,
      syncedAtIso,
    });

    const writeRes = await writeAndFormatSheet({
      session,
      spreadsheetId,
      tab: tabInfo.tab,
      values: sheetPayload.values,
      headerRowNumber: sheetPayload.headerRowNumber,
      dataRowCount: sheetPayload.dataRowCount,
      totalColumns: sheetPayload.totalColumns,
      previousRowCount,
      previousColCount,
    });
    session = writeRes.session;
    didRefresh = didRefresh || writeRes.didRefresh;

    const historyEntry: SyncHistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: syncedAtIso,
      status: "success",
      documentName,
      assemblyName,
      spreadsheetId,
      spreadsheetName: tabInfo.spreadsheetTitle,
      tabName: tabInfo.tab.title,
      spreadsheetUrl: tabInfo.spreadsheetUrl,
      addedCount: diff.summary.addedCount,
      modifiedCount: diff.summary.modifiedCount,
      removedCount: diff.summary.removedCount,
      unchangedCount: diff.summary.unchangedCount,
      changesPreview: buildHumanChangeSummary(diff, 12),
    };

    const response = NextResponse.json({
      ok: true,
      syncedAt: syncedAtIso,
      spreadsheetUrl: tabInfo.spreadsheetUrl,
      tabName: tabInfo.tab.title,
      diff,
      historyEntry,
    });

    if (didRefresh) {
      setOAuthSessionCookie(response, "google", session);
    }
    return response;
  } catch (err) {
    const safe = toSafeErrorPayload(err);
    const response = NextResponse.json(safe.body, { status: safe.status });
    if (safe.body.code === "GOOGLE_AUTH_ERROR") {
      clearOAuthSessionCookie(response, "google");
    }
    return response;
  }
}
