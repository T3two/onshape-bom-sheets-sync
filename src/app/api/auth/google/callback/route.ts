import { NextRequest, NextResponse } from "next/server";
import { getAppBaseUrl } from "@/lib/env";
import { exchangeGoogleCode, fetchGoogleUserInfo } from "@/lib/google";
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
    clearOAuthStateCookie(res, "google");
    return res;
  };

  const { searchParams } = request.nextUrl;
  const error = searchParams.get("error");
  if (error) {
    return redirectHome({
      auth_error: "Google connection failed. Please reconnect your Google account.",
    });
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");

  if (!code || !(await verifyOAuthState("google", state))) {
    return redirectHome({
      auth_error: "Google authentication verification failed. Please try connecting again.",
    });
  }

  try {
    let session = await exchangeGoogleCode(code);
    try {
      const info = await fetchGoogleUserInfo(session);
      session = info.session;
    } catch {
      // Non-fatal: still connected even if optional profile lookup fails
    }

    const res = redirectHome({ connected: "google" });
    setOAuthSessionCookie(res, "google", session);
    return res;
  } catch {
    return redirectHome({
      auth_error: "Google connection failed. Please reconnect your Google account.",
    });
  }
}
