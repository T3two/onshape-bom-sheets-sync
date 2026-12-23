import { NextRequest, NextResponse } from "next/server";
import { generateOAuthState } from "@/lib/crypto";
import { getAppBaseUrl } from "@/lib/env";
import { buildGoogleAuthorizeUrl } from "@/lib/google";
import { setOAuthStateCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const state = generateOAuthState();
    const authorizeUrl = buildGoogleAuthorizeUrl(state);
    const response = NextResponse.redirect(authorizeUrl);
    setOAuthStateCookie(response, "google", state);
    return response;
  } catch (err) {
    const baseUrl = getAppBaseUrl(request.url);
    const msg =
      err instanceof Error ? err.message : "Unable to start Google authentication.";
    const redirectUrl = new URL("/", baseUrl);
    redirectUrl.searchParams.set("auth_error", msg);
    return NextResponse.redirect(redirectUrl);
  }
}
