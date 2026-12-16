import { NextResponse } from "next/server";
import { getAgentActivityStatus } from "@/lib/activity";

/**
 * Cookie-authenticated UI endpoint for reading the agent activity feed
 * and live indicator state from the browser.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const limitRaw = searchParams.get("limit");
  const limit = limitRaw ? Number(limitRaw) : 50;

  const status = await getAgentActivityStatus(
    Number.isFinite(limit) && limit > 0 ? limit : 50
  );

  return NextResponse.json(
    { ok: true, ...status },
    { headers: { "Cache-Control": "no-store" } }
  );
}
