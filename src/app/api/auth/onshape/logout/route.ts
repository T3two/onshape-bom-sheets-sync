import { NextResponse } from "next/server";
import { clearOAuthSessionCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST() {
  const response = NextResponse.json({ ok: true });
  clearOAuthSessionCookie(response, "onshape");
  return response;
}
