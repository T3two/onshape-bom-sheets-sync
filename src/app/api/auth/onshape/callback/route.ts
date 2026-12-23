import { NextRequest, NextResponse } from "next/server";
import { getAppBaseUrl } from "@/lib/env";
import { exchangeOnshapeCode, fetchOnshapeUserInfo } from "@/lib/onshape";
import {
  clearOAuthStateCookie,
  setOAuthSessionCookie,
  verifyOAuthState,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const baseUrl = getAppBaseUrl(request.url);
  const redirectHome = (params: Record<string, string>) => {
    const url = new URL("/", baseUrl);
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
    const res = NextResponse.redirect(url);
    clearOAuthStateCookie(res, "onshape");
    return res;
  };

  const { searchParams } = request.nextUrl;
  const error = searchParams.get("error");
  if (error) {
    return redirectHome({
      auth_error: "Unable to connect to Onshape. Please authenticate again.",
    });
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");

  if (!code || !(await verifyOAuthState("onshape", state))) {
    return redirectHome({
      auth_error: "Onshape authentication verification failed. Please try connecting again.",
    });
  }

  try {
    let session = await exchangeOnshapeCode(code);
    try {
      const info = await fetchOnshapeUserInfo(session);
      session = info.session;
    } catch {
      // Non-fatal: still connected even if optional profile lookup fails
    }

    const res = redirectHome({ connected: "onshape" });
    setOAuthSessionCookie(res, "onshape", session);
    return res;
  } catch {
    return redirectHome({
      auth_error: "Unable to connect to Onshape. Please authenticate again.",
    });
  }
}
