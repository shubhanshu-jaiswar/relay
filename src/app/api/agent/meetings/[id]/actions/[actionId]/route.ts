import { recordAgentActivity } from "@/lib/activity";
import {
  agentError,
  agentOk,
  requireAgentAuth,
  resolveAgentActor,
} from "@/lib/agent-api";
import { meetingStore } from "@/lib/storage";
import type { ActionItem } from "@/lib/types";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; actionId: string }> }
) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  const { id, actionId } = await context.params;
  const existing = await meetingStore.getMeetingById(id);
  if (!existing) {
    return agentError("Meeting not found.", 404);
  }

  const targetIdx = existing.actionItems.findIndex((a) => a.id === actionId);
  if (targetIdx === -1) {
    return agentError("Action item not found.", 404);
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return agentError("Invalid JSON body.", 400);
  }

  const current = existing.actionItems[targetIdx];
  const next: ActionItem = { ...current };
  const changes: string[] = [];

  const completedVal =
    body.completed !== undefined ? body.completed : body.complete;
  if (completedVal !== undefined) {
    if (typeof completedVal !== "boolean") {
      return agentError("complete/completed must be a boolean.", 400);
    }
    next.completed = completedVal;
    changes.push(completedVal ? "completed" : "reopened");
  }

  if (body.owner !== undefined) {
    if (typeof body.owner !== "string") {
      return agentError("owner must be a string.", 400);
    }
    next.owner = body.owner.trim() || "Unassigned";
    changes.push(`owner=${next.owner}`);
  }

  if (body.dueDate !== undefined) {
    if (typeof body.dueDate !== "string") {
      return agentError("dueDate must be a string.", 400);
    }
    next.dueDate = body.dueDate.trim() || "TBD";
    changes.push(`dueDate=${next.dueDate}`);
  }

  const textVal = body.task !== undefined ? body.task : body.text;
  if (textVal !== undefined) {
    if (typeof textVal !== "string" || !textVal.trim()) {
      return agentError("text/task must be a non-empty string.", 400);
    }
    next.task = textVal.trim();
    changes.push("text");
  }

  if (changes.length === 0) {
    return agentError("No valid action item fields provided.", 400);
  }

  const updatedItems = existing.actionItems.map((item, idx) =>
    idx === targetIdx ? next : item
  );

  const updated = await meetingStore.updateMeeting(id, {
    actionItems: updatedItems,
  });
  if (!updated) {
    return agentError("Meeting not found.", 404);
  }

  const actor = resolveAgentActor(request);
  await recordAgentActivity({
    actor,
    action: next.completed && !current.completed ? "complete_action" : "update_action",
    meetingId: id,
    detail: `Action "${next.task}" updated (${changes.join(", ")}) in "${updated.title}"`,
  });

  return agentOk({ actionItem: next, meeting: updated });
}
