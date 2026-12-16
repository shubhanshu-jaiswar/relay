import { NextResponse } from "next/server";
import { syncGmailTrailForSingleMeeting } from "@/lib/google";
import { isGoogleConfigured } from "@/lib/settings";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isGoogleConfigured()) {
    return NextResponse.json(
      { error: "Google OAuth is not configured in environment." },
      { status: 503 }
    );
  }

  const { id } = await context.params;
  try {
    const result = await syncGmailTrailForSingleMeeting(id);
    return NextResponse.json({
      ok: true,
      meeting: result.meeting,
      addedCount: result.addedCount,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to refresh Gmail trail.";
    const status = message === "Meeting not found." ? 404 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
