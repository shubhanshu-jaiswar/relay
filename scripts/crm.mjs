#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function parseDotEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function loadConfig() {
  const workerEnv = parseDotEnvFile(path.join(ROOT_DIR, "worker", ".env"));
  const localEnv = parseDotEnvFile(path.join(ROOT_DIR, ".env.local"));

  const crmUrl = (
    process.env.CRM_URL ||
    workerEnv.CRM_URL ||
    localEnv.CRM_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  const agentToken = (
    process.env.AGENT_TOKEN ||
    workerEnv.AGENT_TOKEN ||
    localEnv.AGENT_TOKEN ||
    ""
  ).trim();

  const actor = (
    process.env.AGENT_ACTOR ||
    workerEnv.AGENT_ACTOR ||
    localEnv.AGENT_ACTOR ||
    "agent"
  ).trim();

  return { crmUrl, agentToken, actor };
}

function parseFlags(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const stripped = arg.slice(2);
      const eqIdx = stripped.indexOf("=");
      if (eqIdx !== -1) {
        flags[stripped.slice(0, eqIdx)] = stripped.slice(eqIdx + 1);
      } else {
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[stripped] = next;
          i += 1;
        } else {
          flags[stripped] = "true";
        }
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

async function callAgentApi(config, apiPath, options = {}) {
  if (!config.crmUrl) {
    throw new Error(
      "CRM_URL is not set. Set CRM_URL in environment or worker/.env."
    );
  }
  if (!config.agentToken) {
    throw new Error(
      "AGENT_TOKEN is not set. Set AGENT_TOKEN in environment or worker/.env."
    );
  }

  const url = `${config.crmUrl}${apiPath}`;
  const res = await fetch(url, {
    method: options.method || "GET",
    headers: {
      "x-agent-token": config.agentToken,
      "x-agent-actor": config.actor,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status} from ${apiPath}: ${text.slice(0, 200)}`);
  }

  if (!res.ok || !json.ok) {
    throw new Error(
      json.error || `Request failed with HTTP ${res.status} on ${apiPath}`
    );
  }

  return json.data;
}

function printUsage() {
  console.log(`Relay Meeting CRM CLI

Usage:
  node scripts/crm.mjs <command> [options]

Commands:
  stats                                Show meeting counts, overdue actions, Google & AI status
  meetings [--status=...] [--q=...]    List meetings (optional --from, --to, --limit)
  search <query>                       Search titles, transcripts, summaries, attendees
  actions [--status=open|overdue|all]  List open/overdue action items across meetings
  sync                                 Trigger Google Calendar + Gmail sync
  activity [--limit=20]                Show recent agent activity log
  meeting <id>                         Fetch full details for a single meeting
  summarise <id>                       Run AI summarisation router for a meeting
  alerts                               Daily Final Check alerts (MOM not sent, overdue, quiet/missed threads)
  trails [meetingId]                   Email threads + ratings, or one meeting trail
  health                               Check /api/agent/health

Options:
  --json                               Print raw JSON response

Configuration:
  Reads CRM_URL and AGENT_TOKEN from environment variables or worker/.env.`);
}

async function main() {
  const { positional, flags } = parseFlags(process.argv.slice(2));
  const command = positional[0];
  const asJson = flags.json === "true";

  if (!command || command === "help" || command === "--help") {
    printUsage();
    process.exit(0);
  }

  const config = loadConfig();

  if (command === "health") {
    const data = await callAgentApi(config, "/api/agent/health");
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    console.log(
      `Healthy (${data.service}) | storage=${data.storage} | ${data.timestamp}`
    );
    return;
  }

  if (command === "stats") {
    const data = await callAgentApi(config, "/api/agent/stats");
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    console.log(`Meetings: ${data.totalMeetings}`);
    console.log(
      `  By status: completed=${data.byStatus.completed}, pending_summary=${data.byStatus.pending_summary}, processing=${data.byStatus.processing}, scheduled=${data.byStatus.scheduled}, draft=${data.byStatus.draft}`
    );
    console.log(
      `Actions: ${data.openActionsCount} open (${data.overdueActionsCount} overdue)`
    );
    console.log(
      `Upcoming meetings: ${data.upcomingMeetingsCount} | Google: ${
        data.google.connected
          ? `connected (${data.google.email})`
          : data.google.configured
          ? "not connected"
          : "not configured"
      }`
    );
    console.log(
      `AI providers configured: ${
        data.configuredAiProviders.length > 0
          ? data.configuredAiProviders.join(", ")
          : "none"
      }`
    );
    return;
  }

  if (command === "meetings") {
    const params = new URLSearchParams();
    if (flags.status) params.set("status", flags.status);
    if (flags.q) params.set("q", flags.q);
    if (flags.from) params.set("from", flags.from);
    if (flags.to) params.set("to", flags.to);
    if (flags.limit) params.set("limit", flags.limit);
    const qs = params.toString();
    const data = await callAgentApi(
      config,
      `/api/agent/meetings${qs ? `?${qs}` : ""}`
    );
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    console.log(`Meetings (${data.meetings.length} of ${data.total}):`);
    for (const m of data.meetings) {
      const open = (m.actionItems || []).filter((a) => !a.completed).length;
      console.log(
        `- [${m.status}] ${m.id} | ${m.startsAt || m.date} | ${m.title}${
          open > 0 ? ` (${open} open actions)` : ""
        }`
      );
    }
    return;
  }

  if (command === "meeting") {
    const id = positional[1];
    if (!id) throw new Error("Usage: node scripts/crm.mjs meeting <id>");
    const data = await callAgentApi(
      config,
      `/api/agent/meetings/${encodeURIComponent(id)}`
    );
    console.log(JSON.stringify(data.meeting, null, 2));
    return;
  }

  if (command === "summarise") {
    const id = positional[1];
    if (!id) throw new Error("Usage: node scripts/crm.mjs summarise <id>");
    const data = await callAgentApi(
      config,
      `/api/agent/meetings/${encodeURIComponent(id)}/summarise`,
      { method: "POST" }
    );
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    console.log(
      `Summarised ${data.meeting.id} ("${data.meeting.title}") via ${data.provider}`
    );
    return;
  }

  if (command === "search") {
    const query = positional.slice(1).join(" ").trim();
    if (!query) throw new Error("Usage: node scripts/crm.mjs search <query>");
    const data = await callAgentApi(
      config,
      `/api/agent/search?q=${encodeURIComponent(query)}`
    );
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    console.log(`Search "${data.query}" (${data.total} matches):`);
    for (const m of data.meetings) {
      console.log(
        `- [${m.status}] ${m.id} | ${m.startsAt || m.date} | ${m.title}`
      );
    }
    return;
  }

  if (command === "actions") {
    const status = flags.status || "open";
    const data = await callAgentApi(
      config,
      `/api/agent/actions?status=${encodeURIComponent(status)}`
    );
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    console.log(
      `Action items (${data.total} shown | ${data.openCount} open, ${data.overdueCount} overdue):`
    );
    for (const a of data.actions) {
      const badge = a.completed
        ? "DONE"
        : a.overdue
        ? `OVERDUE ${a.overdueDays}d`
        : "OPEN";
      console.log(
        `- [${badge}] ${a.id} (${a.meetingId}: ${a.meetingTitle}) | ${a.task} | owner=${a.owner} | due=${a.dueDate}`
      );
    }
    return;
  }

  if (command === "sync") {
    const data = await callAgentApi(config, "/api/agent/sync", {
      method: "POST",
    });
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    const s = data.summary;
    console.log(
      `Google sync complete: fetched=${s.calendarEventsFetched}, created=${s.meetingsCreated}, updated=${s.meetingsUpdated}, gmailMessagesAdded=${s.gmailMessagesAdded}`
    );
    return;
  }

  if (command === "activity") {
    const limit = flags.limit || "20";
    const data = await callAgentApi(
      config,
      `/api/agent/activity?limit=${encodeURIComponent(limit)}`
    );
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    console.log(
      `Agent activity (activeRecently=${data.agentActiveRecently}):`
    );
    for (const item of data.activities) {
      console.log(
        `- ${item.ts} | ${item.actor} | ${item.action}${
          item.meetingId ? ` (${item.meetingId})` : ""
        } | ${item.detail}`
      );
    }
    return;
  }

  if (command === "alerts") {
    const data = await callAgentApi(config, "/api/agent/alerts");
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    console.log(`Daily Final Check: ${data.total} alert(s)`);
    for (const a of data.alerts) {
      console.log(`- [${a.severity}] ${a.title} | owner=${a.owner} | ${a.detail}`);
    }
    return;
  }

  if (command === "trails") {
    const meetingId = positional[1];
    const data = await callAgentApi(
      config,
      `/api/agent/trails${meetingId ? `?meetingId=${encodeURIComponent(meetingId)}` : ""}`
    );
    if (asJson) return console.log(JSON.stringify(data, null, 2));
    if (meetingId) {
      console.log(
        `Trail for ${data.meeting?.title ?? meetingId} | rating=${data.rating ? `${data.rating.score}/100 ${data.rating.grade}` : "n/a"}`
      );
      for (const n of data.trail) {
        console.log(`- ${n.at} [${n.kind}/${n.status}] ${n.title} (${n.actor})`);
      }
    } else {
      console.log(`Email threads (${data.threads.length}):`);
      for (const t of data.threads) {
        console.log(
          `- [${t.health}] ${t.subject} | ${t.messageCount} msgs | last=${t.lastAt} | owner=${t.owner ?? "?"}${t.cadence ? ` | ${t.cadence.label}${t.cadence.missedDay ? ` MISSED ${t.cadence.missedDay}` : ""}` : ""} | meetings=${t.linkedMeetingIds.join(",") || "none"}`
        );
      }
    }
    return;
  }

  throw new Error(`Unknown command "${command}". Run with --help for usage.`);
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
