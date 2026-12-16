import { NextResponse } from "next/server";
import { recordAgentActivity } from "@/lib/activity";
import { syncGoogleCalendarAndGmail } from "@/lib/google";
import { getGoogleConnectionStatus, isGoogleConfigured } from "@/lib/settings";

export async function POST() {
  if (!isGoogleConfigured()) {
    return NextResponse.json(
      { error: "Google OAuth is not configured in environment." },
      { status: 503 }
    );
  }

  try {
    const summary = await syncGoogleCalendarAndGmail();
    const status = await getGoogleConnectionStatus();
    await recordAgentActivity({
      actor: "owner",
      action: "sync_google",
      meetingId: null,
      detail: `Synced Google Calendar & Gmail: ${summary.meetingsCreated} created, ${summary.meetingsUpdated} updated, ${summary.gmailMessagesAdded} emails linked`,
    });
    return NextResponse.json({ ok: true, summary, status });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Google sync failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
