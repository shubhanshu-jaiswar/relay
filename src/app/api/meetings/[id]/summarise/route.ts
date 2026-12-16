import { NextResponse } from "next/server";
import { recordAgentActivity } from "@/lib/activity";
import { summariseAndPersistMeeting } from "@/lib/ai-router";
import { meetingStore } from "@/lib/storage";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const existing = await meetingStore.getMeetingById(id);
  if (!existing) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }

  if (!existing.transcript || !existing.transcript.trim()) {
    return NextResponse.json(
      { error: "Cannot summarise a meeting with an empty transcript." },
      { status: 400 }
    );
  }

  try {
    await meetingStore.updateMeeting(id, { status: "processing" });
    const { meeting, provider } = await summariseAndPersistMeeting(existing);
    await recordAgentActivity({
      actor: "owner",
      action: "summarise_meeting",
      meetingId: id,
      detail: `Summarised "${meeting.title}" via ${provider}`,
    });
    return NextResponse.json({ meeting, provider });
  } catch (err) {
    const current = await meetingStore.getMeetingById(id);
    if (current && current.status === "processing") {
      await meetingStore.updateMeeting(id, {
        status:
          existing.status === "processing" ? "pending_summary" : existing.status,
      });
    }
    const message =
      err instanceof Error ? err.message : "AI fallback summarisation failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
