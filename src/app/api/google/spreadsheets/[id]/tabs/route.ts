import { NextRequest, NextResponse } from "next/server";
import { AppError, toSafeErrorPayload } from "@/lib/errors";
import { listSpreadsheetTabs } from "@/lib/google";
import {
  clearOAuthSessionCookie,
  readOAuthSession,
  setOAuthSessionCookie,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await readOAuthSession("google");
    if (!session) {
      throw new AppError(
        "Google connection failed. Please reconnect your Google account.",
        401,
        "GOOGLE_AUTH_ERROR"
      );
    }

    const { id } = await context.params;
    if (!id || id.length > 160) {
      throw new AppError("Invalid spreadsheet identifier.", 400, "VALIDATION_ERROR");
    }

    const result = await listSpreadsheetTabs(session, id);
    const response = NextResponse.json({
      title: result.title,
      spreadsheetUrl: result.spreadsheetUrl,
      tabs: result.tabs,
    });
    if (result.didRefresh) {
      setOAuthSessionCookie(response, "google", result.session);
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
