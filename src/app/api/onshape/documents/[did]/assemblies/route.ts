import { NextRequest, NextResponse } from "next/server";
import { AppError, toSafeErrorPayload } from "@/lib/errors";
import { listOnshapeAssemblies } from "@/lib/onshape";
import {
  clearOAuthSessionCookie,
  readOAuthSession,
  setOAuthSessionCookie,
} from "@/lib/session";
import { WvmType } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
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
    const wvmRaw = request.nextUrl.searchParams.get("wvm") ?? "w";
    const wvmId = request.nextUrl.searchParams.get("wvmId");

    if (!did || !wvmId || (wvmRaw !== "w" && wvmRaw !== "v" && wvmRaw !== "m")) {
      throw new AppError(
        "Select a valid document and workspace/version first.",
        400,
        "VALIDATION_ERROR"
      );
    }

    const result = await listOnshapeAssemblies(session, did, wvmRaw as WvmType, wvmId);
    const response = NextResponse.json({ assemblies: result.assemblies });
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
