import { recordAgentActivity } from "@/lib/activity";
import {
  agentError,
  agentOk,
  requireAgentAuth,
  resolveAgentActor,
} from "@/lib/agent-api";
import { summariseAndPersistMeeting } from "@/lib/ai-router";
import { meetingStore } from "@/lib/storage";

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

  if (!existing.transcript || !existing.transcript.trim()) {
    return agentError(
      "Cannot summarise a meeting with an empty transcript.",
      400
    );
  }

  const actor = resolveAgentActor(request);
  try {
    await meetingStore.updateMeeting(id, { status: "processing" });
    const { meeting, provider } = await summariseAndPersistMeeting(existing);
    await recordAgentActivity({
      actor,
      action: "summarise_meeting",
      meetingId: id,
      detail: `Summarised "${meeting.title}" via ${provider}`,
    });
    return agentOk({ meeting, provider });
  } catch (err) {
    const current = await meetingStore.getMeetingById(id);
    if (current && current.status === "processing") {
      await meetingStore.updateMeeting(id, {
        status:
          existing.status === "processing" ? "pending_summary" : existing.status,
      });
    }
    const message =
      err instanceof Error ? err.message : "AI summarisation failed.";
    return agentError(message, 502);
  }
}
