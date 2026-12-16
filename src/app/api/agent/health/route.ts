import { agentOk, requireAgentAuth } from "@/lib/agent-api";

export async function GET(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  return agentOk({
    service: "meeting-crm",
    status: "healthy",
    storage: process.env.DATABASE_URL ? "postgres" : "json",
    timestamp: new Date().toISOString(),
  });
}
