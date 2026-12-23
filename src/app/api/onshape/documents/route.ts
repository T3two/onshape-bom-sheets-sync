import { NextRequest, NextResponse } from "next/server";
import { AppError, toSafeErrorPayload } from "@/lib/errors";
import { listOnshapeDocuments } from "@/lib/onshape";
import {
  clearOAuthSessionCookie,
  readOAuthSession,
  setOAuthSessionCookie,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await readOAuthSession("onshape");
    if (!session) {
      throw new AppError(
        "Unable to connect to Onshape. Please authenticate again.",
        401,
        "ONSHAPE_AUTH_ERROR"
      );
    }

    const q = request.nextUrl.searchParams.get("q") ?? undefined;
    const result = await listOnshapeDocuments(session, q);
    const response = NextResponse.json({ documents: result.documents });
    if (result.didRefresh) {
      setOAuthSessionCookie(response, "onshape", result.session);
    }
    return response;
  } catch (err) {
    const safe = toSafeErrorPayload(err);
    const response = NextResponse.json(safe.body, { status: safe.status });
    if (safe.body.code === "ONSHAPE_AUTH_ERROR") {
      clearOAuthSessionCookie(response, "onshape");
    }
    return response;
  }
}
