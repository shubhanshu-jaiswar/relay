import { recordAgentActivity } from "@/lib/activity";
import {
  agentError,
  agentOk,
  requireAgentAuth,
  resolveAgentActor,
} from "@/lib/agent-api";
import { syncGoogleCalendarAndGmail } from "@/lib/google";
import { getGoogleConnectionStatus, isGoogleConfigured } from "@/lib/settings";

export async function POST(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  if (!isGoogleConfigured()) {
    return agentError("Google OAuth is not configured in environment.", 503);
  }

  const actor = resolveAgentActor(request);
  try {
    const summary = await syncGoogleCalendarAndGmail();
    const status = await getGoogleConnectionStatus();
    await recordAgentActivity({
      actor,
      action: "sync_google",
      meetingId: null,
      detail: `Synced Google Calendar & Gmail: ${summary.meetingsCreated} created, ${summary.meetingsUpdated} updated, ${summary.gmailMessagesAdded} emails linked`,
    });
    return agentOk({ summary, status });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Google sync failed.";
    return agentError(message, 502);
  }
}
