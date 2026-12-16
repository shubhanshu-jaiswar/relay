import { recordAgentActivity } from "@/lib/activity";
import {
  agentError,
  agentOk,
  requireAgentAuth,
  resolveAgentActor,
} from "@/lib/agent-api";
import { meetingStore } from "@/lib/storage";
import type { ActionItem } from "@/lib/types";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

  const rawText =
    typeof body.task === "string"
      ? body.task
      : typeof body.text === "string"
      ? body.text
      : "";
  const task = rawText.trim();
  if (!task) {
    return agentError("Action item task (or text) is required.", 400);
  }

  const owner =
    typeof body.owner === "string" && body.owner.trim()
      ? body.owner.trim()
      : "Unassigned";
  const dueDate =
    typeof body.dueDate === "string" && body.dueDate.trim()
      ? body.dueDate.trim()
      : "TBD";
  const completed = Boolean(body.completed ?? body.complete);

  const actionItem: ActionItem = {
    id: `ai-${id}-${Date.now()}-${crypto.randomUUID().slice(0, 4)}`,
    task,
    owner,
    dueDate,
    completed,
  };

  const updated = await meetingStore.updateMeeting(id, {
    actionItems: [...existing.actionItems, actionItem],
  });

  if (!updated) {
    return agentError("Meeting not found.", 404);
  }

  const actor = resolveAgentActor(request);
  await recordAgentActivity({
    actor,
    action: "add_action",
    meetingId: id,
    detail: `Added action "${task}" (owner: ${owner}, due: ${dueDate}) to "${updated.title}"`,
  });

  return agentOk({ actionItem, meeting: updated }, 201);
}
