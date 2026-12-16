import { NextResponse } from "next/server";
import { scheduleStalePendingFallbacks } from "@/lib/ai-router";
import { meetingStore } from "@/lib/storage";
import { slimMeetings } from "@/lib/slim";
import type { CreateMeetingInput } from "@/lib/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") ?? undefined;
  const meetings = await meetingStore.listMeetings(query);
  if (!query) {
    scheduleStalePendingFallbacks(meetings);
  }
  return NextResponse.json({ meetings: slimMeetings(meetings) });
}

export async function POST(request: Request) {
  let body: CreateMeetingInput;
  try {
    body = (await request.json()) as CreateMeetingInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body.title || typeof body.title !== "string" || !body.title.trim()) {
    return NextResponse.json(
      { error: "Meeting title is required." },
      { status: 400 }
    );
  }

  const meeting = await meetingStore.createMeeting({
    title: body.title,
    date: body.date,
    startsAt: body.startsAt,
    endsAt: body.endsAt,
    durationMinutes: body.durationMinutes,
    agenda: typeof body.agenda === "string" ? body.agenda : undefined,
    location: typeof body.location === "string" ? body.location : undefined,
    meetLink: typeof body.meetLink === "string" ? body.meetLink : undefined,
    status: body.status ?? "completed",
    attendees: Array.isArray(body.attendees) ? body.attendees : [],
    transcript: typeof body.transcript === "string" ? body.transcript : "",
    summary: typeof body.summary === "string" ? body.summary : "",
    decisions: Array.isArray(body.decisions) ? body.decisions : [],
    openQuestions: Array.isArray(body.openQuestions) ? body.openQuestions : [],
    actionItems: Array.isArray(body.actionItems) ? body.actionItems : [],
    followUpEmail: body.followUpEmail ?? {
      subject: `Follow-up: ${body.title.trim()}`,
      body: "",
    },
    emailTimeline: Array.isArray(body.emailTimeline) ? body.emailTimeline : [],
  });

  return NextResponse.json({ meeting }, { status: 201 });
}
