import { agentOk, requireAgentAuth } from "@/lib/agent-api";
import { loadTrailsSnapshot } from "@/lib/trails-server";

/** GET /api/agent/alerts — Daily Final Check alerts. */
export async function GET(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;
  const snapshot = await loadTrailsSnapshot();
  return agentOk({
    alerts: snapshot.alerts,
    total: snapshot.alerts.length,
    googleConnected: snapshot.googleConnected,
  });
}
