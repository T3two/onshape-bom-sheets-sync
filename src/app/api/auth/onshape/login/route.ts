import { NextRequest, NextResponse } from "next/server";
import { generateOAuthState } from "@/lib/crypto";
import { getAppBaseUrl } from "@/lib/env";
import { buildOnshapeAuthorizeUrl } from "@/lib/onshape";
import { setOAuthStateCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const state = generateOAuthState();
    const authorizeUrl = buildOnshapeAuthorizeUrl(state);
    const response = NextResponse.redirect(authorizeUrl);
    setOAuthStateCookie(response, "onshape", state);
    return response;
  } catch (err) {
    const baseUrl = getAppBaseUrl(request.url);
    const msg =
      err instanceof Error ? err.message : "Unable to start Onshape authentication.";
    const redirectUrl = new URL("/", baseUrl);
    redirectUrl.searchParams.set("auth_error", msg);
    return NextResponse.redirect(redirectUrl);
  }
}
