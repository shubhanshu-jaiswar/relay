import { NextResponse } from "next/server";
import { scheduleStalePendingFallbacks } from "@/lib/ai-router";
import { meetingStore } from "@/lib/storage";
import type { UpdateMeetingInput } from "@/lib/types";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const meeting = await meetingStore.getMeetingById(id);
  if (!meeting) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }
  scheduleStalePendingFallbacks([meeting]);
  return NextResponse.json({ meeting });
}

export async function PATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  let body: UpdateMeetingInput;
  try {
    body = (await request.json()) as UpdateMeetingInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  // Allowlist: raw mass-assignment could poison records (bad types
  // crash every list view) or forge googleEventId/momSentAt.
  const allowed = ["title","date","startsAt","endsAt","durationMinutes","agenda","location","meetLink","status","attendees","transcript","cleanedTranscript","summary","decisions","openQuestions","actionItems","followUpEmail","emailTimeline","threadLinks","momOwner","organizer"] as const;
  const patch: Record<string, unknown> = {};
  for (const k of allowed) if (k in body) patch[k] = (body as Record<string, unknown>)[k];
  const statuses = ["completed","pending_summary","processing","scheduled","draft"];
  if (patch.status !== undefined && !statuses.includes(String(patch.status)))
    return NextResponse.json({ error: "Invalid status." }, { status: 400 });
  for (const k of ["attendees","decisions","openQuestions","actionItems","emailTimeline","threadLinks"])
    if (patch[k] !== undefined && !Array.isArray(patch[k]))
      return NextResponse.json({ error: `${k} must be an array.` }, { status: 400 });
  for (const k of ["title","transcript","cleanedTranscript","summary","agenda","location","meetLink"])
    if (patch[k] !== undefined && typeof patch[k] !== "string")
      return NextResponse.json({ error: `${k} must be a string.` }, { status: 400 });
  const updated = await meetingStore.updateMeeting(id, patch as UpdateMeetingInput);
  if (!updated) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }
  return NextResponse.json({ meeting: updated });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const deleted = await meetingStore.deleteMeeting(id);
  if (!deleted) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
