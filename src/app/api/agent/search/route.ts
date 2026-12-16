import {
  agentOk,
  matchesMeetingSearch,
  requireAgentAuth,
} from "@/lib/agent-api";
import { meetingStore } from "@/lib/storage";

export async function GET(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim();
  if (!q) {
    return agentOk({ query: "", meetings: [], total: 0 });
  }

  const allMeetings = await meetingStore.listMeetings();
  const matched = allMeetings.filter((m) => matchesMeetingSearch(m, q));

  return agentOk({
    query: q,
    meetings: matched,
    total: matched.length,
  });
}
