import { NextResponse } from "next/server";
import { scheduleStalePendingFallbacks } from "@/lib/ai-router";
import { verifyWorkerRequest } from "@/lib/auth";
import { meetingStore } from "@/lib/storage";

export async function GET(request: Request) {
  const auth = verifyWorkerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const allMeetings = await meetingStore.listMeetings();
  const fallbackTriggered = scheduleStalePendingFallbacks(allMeetings);
  const triggeredSet = new Set(fallbackTriggered);

  const pending = allMeetings
    .filter(
      (meeting) =>
        meeting.status === "pending_summary" && !triggeredSet.has(meeting.id)
    )
    .sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    )
    .map((meeting) => ({
      id: meeting.id,
      title: meeting.title,
      attendees: meeting.attendees,
      transcript: meeting.transcript,
      date: meeting.startsAt || meeting.date,
      agenda: meeting.agenda,
    }));

  return NextResponse.json(
    { meetings: pending, fallbackTriggered },
    { headers: { "Cache-Control": "no-store" } }
  );
}
