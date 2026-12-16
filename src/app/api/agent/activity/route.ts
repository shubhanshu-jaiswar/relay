import { getAgentActivityStatus } from "@/lib/activity";
import { agentOk, requireAgentAuth } from "@/lib/agent-api";

export async function GET(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  const { searchParams } = new URL(request.url);
  const limitRaw = searchParams.get("limit");
  const limit = limitRaw ? Number(limitRaw) : 50;

  const status = await getAgentActivityStatus(
    Number.isFinite(limit) && limit > 0 ? limit : 50
  );

  return agentOk(status);
}
