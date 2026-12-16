import { connection, NextResponse } from "next/server";
import { getGoogleConnectionStatus } from "@/lib/settings";

export async function GET() {
  await connection();
  const status = await getGoogleConnectionStatus();
  return NextResponse.json(status, {
    headers: { "Cache-Control": "no-store" },
  });
}
