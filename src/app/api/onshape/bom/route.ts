import { NextRequest, NextResponse } from "next/server";
import { AppError, toSafeErrorPayload } from "@/lib/errors";
import { fetchOnshapeBom } from "@/lib/onshape";
import {
  clearOAuthSessionCookie,
  readOAuthSession,
  setOAuthSessionCookie,
} from "@/lib/session";
import { WvmType } from "@/lib/types";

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

    const sp = request.nextUrl.searchParams;
    const did = sp.get("did");
    const wvm = sp.get("wvm") ?? "w";
    const wvmId = sp.get("wvmId");
    const eid = sp.get("eid");

    if (!did || !wvmId || !eid || (wvm !== "w" && wvm !== "v" && wvm !== "m")) {
      throw new AppError(
        "Please select a document, workspace/version, and assembly before retrieving the BOM.",
        400,
        "VALIDATION_ERROR"
      );
    }

    const result = await fetchOnshapeBom({
      session,
      did,
      documentName: sp.get("documentName") ?? undefined,
      wvm: wvm as WvmType,
      wvmId,
      refName: sp.get("refName") ?? undefined,
      eid,
      assemblyName: sp.get("assemblyName") ?? undefined,
    });

    const response = NextResponse.json(result.bom);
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
