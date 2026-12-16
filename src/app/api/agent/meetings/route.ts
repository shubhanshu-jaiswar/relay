import { recordAgentActivity } from "@/lib/activity";
import {
  agentError,
  agentOk,
  filterAgentMeetings,
  normalizeAttendeesInput,
  requireAgentAuth,
  resolveAgentActor,
  VALID_MEETING_STATUSES,
} from "@/lib/agent-api";
import { meetingStore } from "@/lib/storage";
import { slimMeeting } from "@/lib/slim";
import { collectThreads, computeMeetingRating } from "@/lib/trails";
import { isHiddenSeriesMeeting } from "@/lib/hidden-series";
import type { CreateMeetingInput, MeetingStatus } from "@/lib/types";

export async function GET(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  if (status && !VALID_MEETING_STATUSES.has(status as MeetingStatus)) {
    return agentError(
      `Invalid status "${status}". Expected one of: ${Array.from(VALID_MEETING_STATUSES).join(", ")}.`,
      400
    );
  }

  const limitParam = searchParams.get("limit");
  const limit = limitParam ? Number(limitParam) : null;
  if (limitParam !== null && (!Number.isFinite(limit) || (limit ?? 0) <= 0)) {
    return agentError("limit must be a positive number.", 400);
  }

  const allMeetings = await meetingStore.listMeetings();
  const { total, meetings } = filterAgentMeetings(allMeetings, {
    status,
    q: searchParams.get("q"),
    from: searchParams.get("from"),
    to: searchParams.get("to"),
    limit,
  });

  const threads = collectThreads(allMeetings);
  return agentOk({
    meetings: meetings.map((m) => ({
      ...(searchParams.get("full") === "1" ? m : slimMeeting(m)),
      rating: isHiddenSeriesMeeting(m) ? null : computeMeetingRating(m, threads),
    })),
    total,
  });
}

export async function POST(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return agentError("Invalid JSON body.", 400);
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return agentError("Meeting title is required.", 400);
  }

  const transcript = typeof body.transcript === "string" ? body.transcript : "";
  const summary = typeof body.summary === "string" ? body.summary : "";

  let status: MeetingStatus;
  if (typeof body.status === "string" && body.status.trim()) {
    const candidate = body.status.trim() as MeetingStatus;
    if (!VALID_MEETING_STATUSES.has(candidate)) {
      return agentError(
        `Invalid status "${candidate}". Expected one of: ${Array.from(VALID_MEETING_STATUSES).join(", ")}.`,
        400
      );
    }
    status = candidate;
  } else if (summary.trim()) {
    status = "completed";
  } else if (transcript.trim()) {
    status = "pending_summary";
  } else {
    status = "scheduled";
  }

  const rawActions = Array.isArray(body.actionItems) ? body.actionItems : [];
  const actionItems = rawActions
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null
    )
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : undefined,
      task:
        typeof item.task === "string"
          ? item.task.trim()
          : typeof item.text === "string"
          ? item.text.trim()
          : "",
      owner:
        typeof item.owner === "string" && item.owner.trim()
          ? item.owner.trim()
          : "Unassigned",
      dueDate:
        typeof item.dueDate === "string" && item.dueDate.trim()
          ? item.dueDate.trim()
          : "TBD",
      completed: Boolean(item.completed ?? item.complete),
    }))
    .filter((a) => a.task.length > 0);

  const rawEmail =
    body.followUpEmail && typeof body.followUpEmail === "object"
      ? (body.followUpEmail as Record<string, unknown>)
      : null;

  const input: CreateMeetingInput = {
    title,
    date: typeof body.date === "string" ? body.date : undefined,
    startsAt: typeof body.startsAt === "string" ? body.startsAt : undefined,
    endsAt: typeof body.endsAt === "string" ? body.endsAt : undefined,
    durationMinutes:
      typeof body.durationMinutes === "number"
        ? body.durationMinutes
        : undefined,
    agenda: typeof body.agenda === "string" ? body.agenda : undefined,
    location: typeof body.location === "string" ? body.location : undefined,
    meetLink: typeof body.meetLink === "string" ? body.meetLink : undefined,
    status,
    attendees: normalizeAttendeesInput(body.attendees),
    transcript,
    summary,
    decisions: Array.isArray(body.decisions)
      ? body.decisions.filter((d): d is string => typeof d === "string")
      : [],
    actionItems,
    followUpEmail: {
      subject:
        rawEmail && typeof rawEmail.subject === "string" && rawEmail.subject.trim()
          ? rawEmail.subject.trim()
          : `Follow-up: ${title}`,
      body:
        rawEmail && typeof rawEmail.body === "string" ? rawEmail.body : "",
    },
  };

  const meeting = await meetingStore.createMeeting(input);
  const actor = resolveAgentActor(request);
  await recordAgentActivity({
    actor,
    action: "create_meeting",
    meetingId: meeting.id,
    detail: `Created meeting "${meeting.title}" (${meeting.status})`,
  });

  return agentOk({ meeting }, 201);
}
