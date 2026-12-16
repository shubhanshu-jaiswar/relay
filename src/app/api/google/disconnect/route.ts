import { NextResponse } from "next/server";
import { disconnectGoogle } from "@/lib/google";
import { getGoogleConnectionStatus } from "@/lib/settings";

export async function POST() {
  await disconnectGoogle();
  const status = await getGoogleConnectionStatus();
  return NextResponse.json({ ok: true, status });
}
