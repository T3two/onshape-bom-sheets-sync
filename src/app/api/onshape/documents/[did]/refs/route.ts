import { NextRequest, NextResponse } from "next/server";
import { AppError, toSafeErrorPayload } from "@/lib/errors";
import { listOnshapeRefs } from "@/lib/onshape";
import {
  clearOAuthSessionCookie,
  readOAuthSession,
  setOAuthSessionCookie,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ did: string }> }
) {
  try {
    const session = await readOAuthSession("onshape");
    if (!session) {
      throw new AppError(
        "Unable to connect to Onshape. Please authenticate again.",
        401,
        "ONSHAPE_AUTH_ERROR"
      );
    }

    const { did } = await context.params;
    if (!did || did.length > 128) {
      throw new AppError("Invalid Onshape document identifier.", 400, "VALIDATION_ERROR");
    }

    const result = await listOnshapeRefs(session, did);
    const response = NextResponse.json({ refs: result.refs });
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
