import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AppError, toSafeErrorPayload } from "@/lib/errors";
import { createGoogleSpreadsheet, listGoogleSpreadsheets } from "@/lib/google";
import {
  clearOAuthSessionCookie,
  readOAuthSession,
  setOAuthSessionCookie,
} from "@/lib/session";

export const dynamic = "force-dynamic";

const createSheetSchema = z.object({
  title: z.string().trim().min(1, "Enter a spreadsheet name.").max(120),
  tabName: z.string().trim().min(1).max(80).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const session = await readOAuthSession("google");
    if (!session) {
      throw new AppError(
        "Google connection failed. Please reconnect your Google account.",
        401,
        "GOOGLE_AUTH_ERROR"
      );
    }

    const q = request.nextUrl.searchParams.get("q") ?? undefined;
    const result = await listGoogleSpreadsheets(session, q);
    const response = NextResponse.json({ spreadsheets: result.spreadsheets });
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

export async function POST(request: NextRequest) {
  try {
    const session = await readOAuthSession("google");
    if (!session) {
      throw new AppError(
        "Google connection failed. Please reconnect your Google account.",
        401,
        "GOOGLE_AUTH_ERROR"
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = createSheetSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues[0]?.message ?? "Invalid spreadsheet details.",
        400,
        "VALIDATION_ERROR"
      );
    }

    const result = await createGoogleSpreadsheet(
      session,
      parsed.data.title,
      parsed.data.tabName ?? "BOM"
    );

    const response = NextResponse.json(
      {
        spreadsheet: result.spreadsheet,
        tab: result.tab,
      },
      { status: 201 }
    );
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
