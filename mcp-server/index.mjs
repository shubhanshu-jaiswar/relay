#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const CRM_URL = (process.env.CRM_URL || "").trim().replace(/\/+$/, "");
const AGENT_TOKEN = (process.env.AGENT_TOKEN || "").trim();
const AGENT_ACTOR = (process.env.AGENT_ACTOR || "agent").trim();

async function callCrm(apiPath, options = {}) {
  if (!CRM_URL) {
    throw new Error("CRM_URL environment variable is required.");
  }
  if (!AGENT_TOKEN) {
    throw new Error("AGENT_TOKEN environment variable is required.");
  }

  const res = await fetch(`${CRM_URL}${apiPath}`, {
    method: options.method || "GET",
    headers: {
      "x-agent-token": AGENT_TOKEN,
      "x-agent-actor": AGENT_ACTOR,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status} from ${apiPath}: ${text.slice(0, 300)}`);
  }

  if (!res.ok || !json.ok) {
    throw new Error(json.error || `HTTP ${res.status} on ${apiPath}`);
  }

  return json.data;
}

function toolResult(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

function toolError(err) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    content: [{ type: "text", text: `Error: ${message}` }],
    isError: true,
  };
}

function registerJsonTool(server, name, description, inputSchema, handler) {
  server.registerTool(
    name,
    {
      description,
      ...(inputSchema ? { inputSchema } : {}),
    },
    async (args) => {
      try {
        const data = await handler(args ?? {});
        return toolResult(data);
      } catch (err) {
        return toolError(err);
      }
    }
  );
}

const AttendeeSchema = z.union([
  z.string(),
  z.object({
    name: z.string(),
    email: z.string().optional(),
    role: z.string().optional(),
  }),
]);

const MeetingStatusSchema = z.enum([
  "completed",
  "pending_summary",
  "processing",
  "scheduled",
  "draft",
]);

const server = new McpServer({
  name: "meeting-crm",
  version: "1.0.0",
});

registerJsonTool(
  server,
  "stats",
  "Get CRM overview stats: meeting counts by status, open/overdue action counts, upcoming meetings, Google connection status, and configured AI providers.",
  undefined,
  async () => callCrm("/api/agent/stats")
);

registerJsonTool(
  server,
  "list_meetings",
  "List meetings with optional filters for status, search query, date range (from/to ISO date or datetime), and limit.",
  {
    status: MeetingStatusSchema.optional().describe("Filter by meeting status"),
    q: z.string().optional().describe("Search query across title, summary, transcript, attendees"),
    from: z.string().optional().describe("Start date/ISO timestamp filter (inclusive)"),
    to: z.string().optional().describe("End date/ISO timestamp filter (inclusive)"),
    limit: z.number().int().positive().optional().describe("Max meetings to return"),
  },
  async ({ status, q, from, to, limit }) => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (q) params.set("q", q);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (limit !== undefined) params.set("limit", String(limit));
    const qs = params.toString();
    return callCrm(`/api/agent/meetings${qs ? `?${qs}` : ""}`);
  }
);

registerJsonTool(
  server,
  "get_meeting",
  "Fetch complete details for a single meeting by ID (transcript, summary, decisions, action items, attendees, email trail).",
  {
    id: z.string().min(1).describe("Meeting ID (e.g. mtg-1234abcd)"),
  },
  async ({ id }) => callCrm(`/api/agent/meetings/${encodeURIComponent(id)}`)
);

registerJsonTool(
  server,
  "create_meeting",
  "Create a new scheduled meeting or meeting with a transcript.",
  {
    title: z.string().min(1).describe("Meeting title"),
    startsAt: z.string().optional().describe("ISO start timestamp"),
    endsAt: z.string().optional().describe("ISO end timestamp"),
    durationMinutes: z.number().int().positive().optional().describe("Duration in minutes"),
    agenda: z.string().optional().describe("Meeting agenda"),
    location: z.string().optional().describe("Location or room"),
    meetLink: z.string().optional().describe("Video meeting link"),
    attendees: z.array(AttendeeSchema).optional().describe("List of attendees"),
    transcript: z.string().optional().describe("Meeting transcript text"),
    summary: z.string().optional().describe("Executive summary"),
    status: MeetingStatusSchema.optional().describe("Meeting status override"),
  },
  async (args) =>
    callCrm("/api/agent/meetings", {
      method: "POST",
      body: args,
    })
);

registerJsonTool(
  server,
  "update_meeting",
  "Update fields on an existing meeting (title, agenda, startsAt, endsAt, attendees, status, transcript, summary).",
  {
    id: z.string().min(1).describe("Meeting ID"),
    title: z.string().optional(),
    agenda: z.string().optional(),
    startsAt: z.string().optional(),
    endsAt: z.string().optional(),
    durationMinutes: z.number().int().positive().optional(),
    location: z.string().optional(),
    meetLink: z.string().optional(),
    attendees: z.array(AttendeeSchema).optional(),
    status: MeetingStatusSchema.optional(),
    transcript: z.string().optional(),
    summary: z.string().optional(),
  },
  async ({ id, ...patch }) =>
    callCrm(`/api/agent/meetings/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: patch,
    })
);

registerJsonTool(
  server,
  "delete_meeting",
  "Delete a meeting by ID.",
  {
    id: z.string().min(1).describe("Meeting ID"),
  },
  async ({ id }) =>
    callCrm(`/api/agent/meetings/${encodeURIComponent(id)}`, {
      method: "DELETE",
    })
);

registerJsonTool(
  server,
  "summarise_meeting",
  "Run the multi-provider AI summarisation router on a meeting's transcript and persist summary, decisions, action items, and follow-up email draft.",
  {
    id: z.string().min(1).describe("Meeting ID"),
  },
  async ({ id }) =>
    callCrm(`/api/agent/meetings/${encodeURIComponent(id)}/summarise`, {
      method: "POST",
    })
);

registerJsonTool(
  server,
  "list_actions",
  "List open, overdue, or all action items across all meetings.",
  {
    status: z
      .enum(["open", "overdue", "all"])
      .optional()
      .describe('Filter action items ("open", "overdue", or "all"; defaults to "open")'),
  },
  async ({ status }) => {
    const qs = status ? `?status=${encodeURIComponent(status)}` : "";
    return callCrm(`/api/agent/actions${qs}`);
  }
);

registerJsonTool(
  server,
  "add_action",
  "Add a new action item to a meeting.",
  {
    meetingId: z.string().min(1).describe("Meeting ID"),
    text: z.string().min(1).describe("Action item description"),
    owner: z.string().optional().describe("Action item owner"),
    dueDate: z.string().optional().describe("Due date (YYYY-MM-DD or TBD)"),
  },
  async ({ meetingId, text, owner, dueDate }) =>
    callCrm(`/api/agent/meetings/${encodeURIComponent(meetingId)}/actions`, {
      method: "POST",
      body: { text, owner, dueDate },
    })
);

registerJsonTool(
  server,
  "complete_action",
  "Complete or update an action item on a meeting.",
  {
    meetingId: z.string().min(1).describe("Meeting ID"),
    actionId: z.string().min(1).describe("Action item ID"),
    complete: z.boolean().optional().describe("Completion state (defaults to true)"),
    owner: z.string().optional().describe("Updated owner"),
    dueDate: z.string().optional().describe("Updated due date"),
    text: z.string().optional().describe("Updated task text"),
  },
  async ({ meetingId, actionId, complete = true, owner, dueDate, text }) =>
    callCrm(
      `/api/agent/meetings/${encodeURIComponent(meetingId)}/actions/${encodeURIComponent(actionId)}`,
      {
        method: "PATCH",
        body: {
          complete,
          ...(owner !== undefined ? { owner } : {}),
          ...(dueDate !== undefined ? { dueDate } : {}),
          ...(text !== undefined ? { text } : {}),
        },
      }
    )
);

registerJsonTool(
  server,
  "sync_google",
  "Trigger a Google Calendar + Gmail sync on the CRM.",
  undefined,
  async () => callCrm("/api/agent/sync", { method: "POST" })
);

registerJsonTool(
  server,
  "search",
  "Full-text search across meeting titles, transcripts, summaries, decisions, action items, and attendees.",
  {
    q: z.string().min(1).describe("Search query"),
  },
  async ({ q }) =>
    callCrm(`/api/agent/search?q=${encodeURIComponent(q)}`)
);

registerJsonTool(
  server,
  "get_alerts",
  "Daily Final Check alerts: MOM not sent >24h, overdue actions, quiet email threads, missed recurring (daily report) threads. Each with owner and since.",
  undefined,
  async () => callCrm("/api/agent/alerts")
);

registerJsonTool(
  server,
  "get_trails",
  "Email threads linked to meetings with cadence/health, meeting ratings /100, or one meeting's unified trail (agenda, emails, recording, MOM, actions) when meetingId is given.",
  {
    meetingId: z.string().optional().describe("Optional meeting ID for its trail + rating"),
  },
  async ({ meetingId }) =>
    callCrm(
      `/api/agent/trails${meetingId ? `?meetingId=${encodeURIComponent(meetingId)}` : ""}`
    )
);

registerJsonTool(
  server,
  "get_activity",
  "Fetch the recent agent activity log from the CRM.",
  {
    limit: z.number().int().positive().max(200).optional().describe("Max rows to return"),
  },
  async ({ limit }) => {
    const qs = limit !== undefined ? `?limit=${limit}` : "";
    return callCrm(`/api/agent/activity${qs}`);
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
