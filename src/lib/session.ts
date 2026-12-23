import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { decryptPayload, encryptPayload, safeEqualString } from "./crypto";
import { OAuthSession } from "./types";

export const COOKIE_NAMES = {
  onshapeSession: "bomsync_onshape",
  googleSession: "bomsync_google",
  onshapeState: "bomsync_onshape_state",
  googleState: "bomsync_google_state",
} as const;

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const STATE_MAX_AGE_SECONDS = 60 * 10; // 10 minutes

function isSecureCookie(): boolean {
  return process.env.NODE_ENV === "production";
}

function baseCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export async function readOAuthSession(
  provider: "onshape" | "google"
): Promise<OAuthSession | null> {
  const cookieStore = await cookies();
  const name =
    provider === "onshape" ? COOKIE_NAMES.onshapeSession : COOKIE_NAMES.googleSession;
  const raw = cookieStore.get(name)?.value;
  if (!raw) return null;
  const parsed = decryptPayload<OAuthSession>(raw);
  if (!parsed || typeof parsed.accessToken !== "string") {
    return null;
  }
  return parsed;
}

export function setOAuthSessionCookie(
  response: NextResponse,
  provider: "onshape" | "google",
  session: OAuthSession
): void {
  const name =
    provider === "onshape" ? COOKIE_NAMES.onshapeSession : COOKIE_NAMES.googleSession;
  const value = encryptPayload(session);
  response.cookies.set(name, value, baseCookieOptions(SESSION_MAX_AGE_SECONDS));
}

export function clearOAuthSessionCookie(
  response: NextResponse,
  provider: "onshape" | "google"
): void {
  const name =
    provider === "onshape" ? COOKIE_NAMES.onshapeSession : COOKIE_NAMES.googleSession;
  response.cookies.set(name, "", {
    ...baseCookieOptions(0),
    maxAge: 0,
  });
}

export function setOAuthStateCookie(
  response: NextResponse,
  provider: "onshape" | "google",
  state: string
): void {
  const name =
    provider === "onshape" ? COOKIE_NAMES.onshapeState : COOKIE_NAMES.googleState;
  response.cookies.set(name, state, baseCookieOptions(STATE_MAX_AGE_SECONDS));
}

export function clearOAuthStateCookie(
  response: NextResponse,
  provider: "onshape" | "google"
): void {
  const name =
    provider === "onshape" ? COOKIE_NAMES.onshapeState : COOKIE_NAMES.googleState;
  response.cookies.set(name, "", {
    ...baseCookieOptions(0),
    maxAge: 0,
  });
}

export async function verifyOAuthState(
  provider: "onshape" | "google",
  returnedState: string | null
): Promise<boolean> {
  if (!returnedState) return false;
  const cookieStore = await cookies();
  const name =
    provider === "onshape" ? COOKIE_NAMES.onshapeState : COOKIE_NAMES.googleState;
  const stored = cookieStore.get(name)?.value;
  if (!stored) return false;
  return safeEqualString(stored, returnedState);
}
