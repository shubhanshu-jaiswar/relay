import { recordAgentActivity } from "@/lib/activity";
import {
  agentError,
  agentOk,
  normalizeAttendeesInput,
  requireAgentAuth,
  resolveAgentActor,
  VALID_MEETING_STATUSES,
} from "@/lib/agent-api";
import { meetingStore } from "@/lib/storage";
import type { MeetingStatus, UpdateMeetingInput } from "@/lib/types";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  const { id } = await context.params;
  const meeting = await meetingStore.getMeetingById(id);
  if (!meeting) {
    return agentError("Meeting not found.", 404);
  }

  return agentOk({ meeting });
}

export async function PATCH(request: Request, context: RouteContext) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  const { id } = await context.params;
  const existing = await meetingStore.getMeetingById(id);
  if (!existing) {
    return agentError("Meeting not found.", 404);
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return agentError("Invalid JSON body.", 400);
  }

  const patch: UpdateMeetingInput = {};
  const changedFields: string[] = [];

  if (body.title !== undefined) {
    if (typeof body.title !== "string" || !body.title.trim()) {
      return agentError("title must be a non-empty string.", 400);
    }
    patch.title = body.title.trim();
    changedFields.push("title");
  }

  if (body.agenda !== undefined) {
    if (typeof body.agenda !== "string") {
      return agentError("agenda must be a string.", 400);
    }
    patch.agenda = body.agenda;
    changedFields.push("agenda");
  }

  if (body.startsAt !== undefined) {
    if (typeof body.startsAt !== "string") {
      return agentError("startsAt must be an ISO date string.", 400);
    }
    patch.startsAt = body.startsAt;
    patch.date = body.startsAt;
    changedFields.push("startsAt");
  }

  if (body.endsAt !== undefined) {
    if (typeof body.endsAt !== "string") {
      return agentError("endsAt must be an ISO date string.", 400);
    }
    patch.endsAt = body.endsAt;
    changedFields.push("endsAt");
  }

  if (body.durationMinutes !== undefined) {
    if (typeof body.durationMinutes !== "number" || body.durationMinutes <= 0) {
      return agentError("durationMinutes must be a positive number.", 400);
    }
    patch.durationMinutes = body.durationMinutes;
    changedFields.push("durationMinutes");
  }

  if (body.location !== undefined) {
    if (typeof body.location !== "string") {
      return agentError("location must be a string.", 400);
    }
    patch.location = body.location;
    changedFields.push("location");
  }

  if (body.meetLink !== undefined) {
    if (typeof body.meetLink !== "string") {
      return agentError("meetLink must be a string.", 400);
    }
    patch.meetLink = body.meetLink;
    changedFields.push("meetLink");
  }

  if (body.attendees !== undefined) {
    if (!Array.isArray(body.attendees)) {
      return agentError("attendees must be an array.", 400);
    }
    patch.attendees = normalizeAttendeesInput(body.attendees);
    changedFields.push("attendees");
  }

  if (body.status !== undefined) {
    if (
      typeof body.status !== "string" ||
      !VALID_MEETING_STATUSES.has(body.status as MeetingStatus)
    ) {
      return agentError(
        `Invalid status. Expected one of: ${Array.from(VALID_MEETING_STATUSES).join(", ")}.`,
        400
      );
    }
    patch.status = body.status as MeetingStatus;
    changedFields.push("status");
  }

  if (body.transcript !== undefined) {
    if (typeof body.transcript !== "string") {
      return agentError("transcript must be a string.", 400);
    }
    patch.transcript = body.transcript;
    changedFields.push("transcript");
  }

  if (body.summary !== undefined) {
    if (typeof body.summary !== "string") {
      return agentError("summary must be a string.", 400);
    }
    patch.summary = body.summary;
    changedFields.push("summary");
  }

  if (body.decisions !== undefined) {
    if (!Array.isArray(body.decisions)) {
      return agentError("decisions must be an array of strings.", 400);
    }
    patch.decisions = body.decisions.filter(
      (d): d is string => typeof d === "string"
    );
    changedFields.push("decisions");
  }

  if (changedFields.length === 0) {
    return agentError("No valid fields provided to update.", 400);
  }

  const updated = await meetingStore.updateMeeting(id, patch);
  if (!updated) {
    return agentError("Meeting not found.", 404);
  }

  const actor = resolveAgentActor(request);
  await recordAgentActivity({
    actor,
    action: "update_meeting",
    meetingId: id,
    detail: `Updated "${updated.title}" (${changedFields.join(", ")})`,
  });

  return agentOk({ meeting: updated });
}

export async function DELETE(request: Request, context: RouteContext) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  const { id } = await context.params;
  const existing = await meetingStore.getMeetingById(id);
  if (!existing) {
    return agentError("Meeting not found.", 404);
  }

  const deleted = await meetingStore.deleteMeeting(id);
  if (!deleted) {
    return agentError("Meeting not found.", 404);
  }

  const actor = resolveAgentActor(request);
  await recordAgentActivity({
    actor,
    action: "delete_meeting",
    meetingId: id,
    detail: `Deleted meeting "${existing.title}"`,
  });

  return agentOk({ deleted: true, id });
}
