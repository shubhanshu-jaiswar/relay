# Meeting CRM MCP Server

Stdio [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server built with `@modelcontextprotocol/sdk` that lets an orchestrator agent (such as your agent, Claude Code, or Antigravity) manage Relay Meeting CRM programmatically via `/api/agent/*`.

## Installation

```bash
cd mcp-server
npm install
```

## Required Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `CRM_URL` | Yes | — | Base URL of your deployed or local Meeting CRM (e.g. `https://your-crm.vercel.app`) |
| `AGENT_TOKEN` | Yes | — | Secret matching `AGENT_TOKEN` on the CRM server (sent in `x-agent-token`) |
| `AGENT_ACTOR` | No | `agent` | Actor label recorded in `agent_activity` (sent in `x-agent-actor`) |

## Exposed Tools

| Tool | Description |
| --- | --- |
| `stats` | Counts by meeting status, open/overdue action counts, upcoming meetings, Google status, configured AI providers |
| `list_meetings` | List meetings filtered by `status`, `q`, `from`, `to`, `limit` |
| `get_meeting` | Fetch full meeting record by `id` |
| `create_meeting` | Create a scheduled meeting or meeting with a transcript |
| `update_meeting` | Update `title`, `agenda`, `startsAt`, `endsAt`, `attendees`, `status`, etc. |
| `delete_meeting` | Delete a meeting by `id` |
| `summarise_meeting` | Trigger AI summarisation router on a meeting's transcript |
| `list_actions` | List `open`, `overdue`, or `all` action items across meetings |
| `add_action` | Add a new action item to a meeting |
| `complete_action` | Complete or update an action item (`complete`, `owner`, `dueDate`, `text`) |
| `sync_google` | Run Google Calendar + Gmail sync |
| `search` | Search across titles, transcripts, summaries, and attendees |
| `get_activity` | Read recent `agent_activity` log entries |

---

## Client Setup

### Claude Code

Add via CLI:

```bash
claude mcp add meeting-crm \
  -e CRM_URL="https://your-crm.vercel.app" \
  -e AGENT_TOKEN="your-agent-token" \
  -- node /absolute/path/to/meeting-crm/mcp-server/index.mjs
```

Or add to `.mcp.json` / `~/.claude.json`:

```json
{
  "mcpServers": {
    "meeting-crm": {
      "command": "node",
      "args": ["/absolute/path/to/meeting-crm/mcp-server/index.mjs"],
      "env": {
        "CRM_URL": "https://your-crm.vercel.app",
        "AGENT_TOKEN": "your-agent-token"
      }
    }
  }
}
```

### Antigravity / Generic MCP Client

Add the stdio server entry to your Antigravity MCP configuration (`~/.gemini/antigravity/mcp_config.json` or client equivalent):

```json
{
  "mcpServers": {
    "meeting-crm": {
      "command": "node",
      "args": ["/absolute/path/to/meeting-crm/mcp-server/index.mjs"],
      "env": {
        "CRM_URL": "https://your-crm.vercel.app",
        "AGENT_TOKEN": "your-agent-token",
        "AGENT_ACTOR": "agent"
      }
    }
  }
}
```

### Quick Smoke Test (JSON-RPC over stdio)

```bash
printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"1.0"}}}\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n' \
  | CRM_URL="http://localhost:3000" AGENT_TOKEN="test" node mcp-server/index.mjs
```
