import { NextResponse } from "next/server";
import { getDemoBomResponse } from "@/lib/demo-data";
import { isDemoModeAllowed } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDemoModeAllowed()) {
    return NextResponse.json(
      { error: "Sample BOM mode is disabled in this environment." },
      { status: 403 }
    );
  }
  return NextResponse.json(getDemoBomResponse());
}
