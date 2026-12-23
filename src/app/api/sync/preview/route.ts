import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AppError, toSafeErrorPayload } from "@/lib/errors";
import { ensureSpreadsheetTab, readSheetValues } from "@/lib/google";
import {
  clearOAuthSessionCookie,
  readOAuthSession,
  setOAuthSessionCookie,
} from "@/lib/session";
import { computeSyncDiff } from "@/lib/sync-engine";
import { BomItem } from "@/lib/types";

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

const previewSchema = z.object({
  spreadsheetId: z.string().min(1, "Select a destination Google Sheet."),
  tabName: z.string().trim().min(1, "Select or enter a worksheet tab.").max(100),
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
    const parsedBody = previewSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      throw new AppError(
        parsedBody.error.issues[0]?.message ?? "Invalid sync preview request.",
        400,
        "VALIDATION_ERROR"
      );
    }

    const { spreadsheetId, tabName, items } = parsedBody.data;
    let didRefresh = false;

    const tabInfo = await ensureSpreadsheetTab(session, spreadsheetId, tabName);
    session = tabInfo.session;
    didRefresh = didRefresh || tabInfo.didRefresh;

    const readRes = await readSheetValues(session, spreadsheetId, tabInfo.tab.title);
    session = readRes.session;
    didRefresh = didRefresh || readRes.didRefresh;

    const { diff } = computeSyncDiff(items, readRes.values);

    const response = NextResponse.json({
      diff,
      spreadsheetTitle: tabInfo.spreadsheetTitle,
      spreadsheetUrl: tabInfo.spreadsheetUrl,
      tabName: tabInfo.tab.title,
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
