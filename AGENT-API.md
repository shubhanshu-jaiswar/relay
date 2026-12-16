# Relay Meeting CRM — Agent Control Layer API (`AGENT-API.md`)

Programmatic REST API under `/api/agent/*` enabling an orchestrator agent (your AI agent) to inspect and manage meetings, action items, AI summaries, Google sync, and activity logs in real time while the owner watches live in the web UI.

---

## Authentication & Response Format

- **Authentication**: Every `/api/agent/*` route bypasses browser cookie auth in `src/proxy.ts` and requires the `x-agent-token` header matching the `AGENT_TOKEN` environment variable (constant-time comparison). Requests missing or mismatching `x-agent-token` receive `401`.
- **Optional Actor Header**: Pass `x-agent-actor: <name>` (defaults to `agent`) to label entries recorded in `agent_activity`.
- **Consistent JSON Envelope**:
  - Success: `{ "ok": true, "data": ... }`
  - Error: `{ "ok": false, "error": "..." }`

```bash
export CRM_URL="https://your-crm.vercel.app"
export AGENT_TOKEN="your-agent-token"
```

---

## Endpoints

### 1. Health Check
`GET /api/agent/health`

```bash
curl -sS "$CRM_URL/api/agent/health" \
  -H "x-agent-token: $AGENT_TOKEN"
```

---

### 2. CRM Stats
`GET /api/agent/stats`

Returns meeting counts by status (`completed`, `pending_summary`, `processing`, `scheduled`, `draft`), open & overdue action item counts, upcoming meetings, Google OAuth connection status, and configured AI fallback providers.

```bash
curl -sS "$CRM_URL/api/agent/stats" \
  -H "x-agent-token: $AGENT_TOKEN"
```

---

### 3. List Meetings
`GET /api/agent/meetings`

Optional query parameters:
- `status`: `completed | pending_summary | processing | scheduled | draft`
- `q`: Search text (title, agenda, summary, transcript, decisions, action items, attendees)
- `from`: Start date or ISO timestamp (`YYYY-MM-DD` or ISO-8601)
- `to`: End date or ISO timestamp (`YYYY-MM-DD` or ISO-8601)
- `limit`: Positive integer max results

```bash
curl -sS "$CRM_URL/api/agent/meetings?status=scheduled&from=2026-12-01&limit=10" \
  -H "x-agent-token: $AGENT_TOKEN"
```

---

### 4. Get Single Meeting
`GET /api/agent/meetings/[id]`

```bash
curl -sS "$CRM_URL/api/agent/meetings/mtg-1234abcd" \
  -H "x-agent-token: $AGENT_TOKEN"
```

---

### 5. Create Meeting
`POST /api/agent/meetings`

Create a scheduled meeting or a meeting with a transcript. If `status` is omitted:
- defaults to `completed` if `summary` is provided
- defaults to `pending_summary` if `transcript` is provided without `summary`
- defaults to `scheduled` otherwise

Logs `create_meeting` to `agent_activity`.

```bash
# Create a scheduled meeting
curl -sS -X POST "$CRM_URL/api/agent/meetings" \
  -H "x-agent-token: $AGENT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Q1 Renewal Check-in",
    "startsAt": "2026-12-20T15:00:00Z",
    "durationMinutes": 30,
    "agenda": "Review contract renewal terms and rollout timeline",
    "attendees": [
      { "name": "Priya Sharma", "email": "priya@acme.io", "role": "VP Ops" }
    ]
  }'

# Create a meeting with transcript (auto-queues pending_summary)
curl -sS -X POST "$CRM_URL/api/agent/meetings" \
  -H "x-agent-token: $AGENT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Pricing Call with Acme",
    "attendees": ["Priya Sharma", "Rohan"],
    "transcript": "Priya: We need annual billing at 15% off by Friday. Rohan: Done, will send revised quote tomorrow."
  }'
```

---

### 6. Update Meeting
`PATCH /api/agent/meetings/[id]`

Update any of: `title`, `agenda`, `startsAt`, `endsAt`, `durationMinutes`, `location`, `meetLink`, `attendees`, `status`, `transcript`, `summary`, `decisions`.

Logs `update_meeting` to `agent_activity`.

```bash
curl -sS -X PATCH "$CRM_URL/api/agent/meetings/mtg-1234abcd" \
  -H "x-agent-token: $AGENT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Q1 Renewal & Expansion Sync",
    "agenda": "Confirm enterprise tier pricing and onboarding date",
    "status": "scheduled"
  }'
```

---

### 7. Delete Meeting
`DELETE /api/agent/meetings/[id]`

Logs `delete_meeting` to `agent_activity`.

```bash
curl -sS -X DELETE "$CRM_URL/api/agent/meetings/mtg-1234abcd" \
  -H "x-agent-token: $AGENT_TOKEN"
```

---

### 8. Summarise Meeting (AI Router)
`POST /api/agent/meetings/[id]/summarise`

Runs the multi-provider AI summarisation router (`GROQ_API_KEY` → `NVIDIA_API_KEY` → `OPENROUTER_API_KEY`) on the meeting's transcript, persists `summary`, `decisions`, `actionItems`, `followUpEmail`, and sets status to `completed`.

Logs `summarise_meeting` to `agent_activity`.

```bash
curl -sS -X POST "$CRM_URL/api/agent/meetings/mtg-1234abcd/summarise" \
  -H "x-agent-token: $AGENT_TOKEN"
```

---

### 9. Add Action Item
`POST /api/agent/meetings/[id]/actions`

Accepts `text` (or `task`), optional `owner` (defaults to `"Unassigned"`), optional `dueDate` (defaults to `"TBD"`), and optional `complete`/`completed`.

Logs `add_action` to `agent_activity`.

```bash
curl -sS -X POST "$CRM_URL/api/agent/meetings/mtg-1234abcd/actions" \
  -H "x-agent-token: $AGENT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "text": "Send revised MSA to Priya",
    "owner": "Rohan",
    "dueDate": "2026-12-18"
  }'
```

---

### 10. Update / Complete Action Item
`PATCH /api/agent/meetings/[id]/actions/[actionId]`

Supports `complete` (or `completed`), `owner`, `dueDate`, and `text` (or `task`).

Logs `complete_action` or `update_action` to `agent_activity`.

```bash
curl -sS -X PATCH "$CRM_URL/api/agent/meetings/mtg-1234abcd/actions/ai-mtg-1234abcd-1" \
  -H "x-agent-token: $AGENT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "complete": true,
    "owner": "Rohan"
  }'
```

---

### 11. List Open / Overdue Action Items
`GET /api/agent/actions`

Query parameter `status`: `open` (default, includes overdue + non-overdue open actions), `overdue`, or `all`.

```bash
curl -sS "$CRM_URL/api/agent/actions?status=overdue" \
  -H "x-agent-token: $AGENT_TOKEN"
```

---

### 12. Search Meetings
`GET /api/agent/search?q=<query>`

Searches meeting titles, transcripts, summaries, agendas, decisions, action items, and attendees.

```bash
curl -sS "$CRM_URL/api/agent/search?q=pricing" \
  -H "x-agent-token: $AGENT_TOKEN"
```

---

### 13. Google Calendar + Gmail Sync
`POST /api/agent/sync`

Triggers Google Calendar + Gmail synchronization and logs `sync_google` to `agent_activity`.

```bash
curl -sS -X POST "$CRM_URL/api/agent/sync" \
  -H "x-agent-token: $AGENT_TOKEN"
```

---

### 14. Agent Activity Log
`GET /api/agent/activity?limit=50`

Returns recent `agent_activity` entries (`id`, `ts`, `actor`, `action`, `meetingId`, `detail`) along with `lastAgentActionAt` and `agentActiveRecently` (true if an agent acted within the last 5 minutes).

```bash
curl -sS "$CRM_URL/api/agent/activity?limit=25" \
  -H "x-agent-token: $AGENT_TOKEN"
```
