import { connection, NextResponse } from "next/server";
import { loadTrailsSnapshot } from "@/lib/trails-server";

export async function GET() {
  await connection();
  const snapshot = await loadTrailsSnapshot();
  return NextResponse.json(
    {
      threads: snapshot.threads,
      alerts: snapshot.alerts,
      ratings: snapshot.ratings,
      googleConnected: snapshot.googleConnected,
      googleEmail: snapshot.googleEmail,
      cacheFetchedAt: snapshot.cacheFetchedAt,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
