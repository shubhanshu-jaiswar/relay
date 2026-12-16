import {
  agentError,
  agentOk,
  collectActionItemsAcrossMeetings,
  requireAgentAuth,
} from "@/lib/agent-api";
import { meetingStore } from "@/lib/storage";

export async function GET(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status") ?? "open";
  if (
    statusParam !== "open" &&
    statusParam !== "overdue" &&
    statusParam !== "all"
  ) {
    return agentError(
      'Invalid status filter. Expected "open", "overdue", or "all".',
      400
    );
  }

  const meetings = await meetingStore.listMeetings();
  const { actions, openCount, overdueCount } = collectActionItemsAcrossMeetings(
    meetings,
    statusParam
  );

  return agentOk({
    actions,
    total: actions.length,
    openCount,
    overdueCount,
  });
}
