import { NextResponse } from "next/server";
import { getConfigStatus } from "@/lib/env";
import { readOAuthSession } from "@/lib/session";
import { AppStatusResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = getConfigStatus();
  const [onshapeSession, googleSession] = await Promise.all([
    readOAuthSession("onshape"),
    readOAuthSession("google"),
  ]);

  const response: AppStatusResponse = {
    onshape: {
      ...cfg.onshape,
      connected: Boolean(onshapeSession),
      user: onshapeSession
        ? {
            name: onshapeSession.userName,
            email: onshapeSession.userEmail,
          }
        : undefined,
    },
    google: {
      ...cfg.google,
      connected: Boolean(googleSession),
      user: googleSession
        ? {
            name: googleSession.userName,
            email: googleSession.userEmail,
          }
        : undefined,
    },
    sessionConfigured: cfg.sessionConfigured,
    demoModeAllowed: cfg.demoModeAllowed,
  };

  return NextResponse.json(response);
}
