#!/usr/bin/env node

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function loadDotEnvIfPresent() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), ".env"),
  ];

  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIndex = trimmed.indexOf("=");
      if (eqIndex <= 0) continue;
      const key = trimmed.slice(0, eqIndex).trim();
      let value = trimmed.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = value;
      }
    }
  }
}

loadDotEnvIfPresent();

const CRM_URL = (process.env.CRM_URL || "").replace(/\/+$/, "");
const WORKER_TOKEN = process.env.WORKER_TOKEN || "";
const TRIGGER_TOPIC = (process.env.TRIGGER_TOPIC || "").trim();
const TRIGGER_BASE_URL = (
  process.env.TRIGGER_BASE_URL?.trim() || "https://ntfy.sh"
).replace(/\/+$/, "");
const AGY_BIN = process.env.AGY_BIN || "agy";
const AGY_TIMEOUT_MS = Number(process.env.AGY_TIMEOUT_MS || 300_000);
const SAFETY_RECHECK_INTERVAL_MS = 15 * 60_000;
const STREAM_INACTIVITY_TIMEOUT_MS = 120_000;

if (!CRM_URL) {
  console.error("[worker] Missing required CRM_URL environment variable.");
  process.exit(1);
}

if (!WORKER_TOKEN) {
  console.error("[worker] Missing required WORKER_TOKEN environment variable.");
  process.exit(1);
}

if (!TRIGGER_TOPIC) {
  console.error("[worker] Missing required TRIGGER_TOPIC environment variable.");
  process.exit(1);
}

const NTFY_STREAM_URL = `${TRIGGER_BASE_URL}/${encodeURIComponent(TRIGGER_TOPIC)}/json`;

let shuttingDown = false;
let safetyTimer = null;
let reconnectTimer = null;
let reconnectResolve = null;
let streamAbortController = null;
let streamAttempt = 0;
let cycleRunning = false;
let cycleQueued = false;

function formatAttendees(attendees) {
  if (!Array.isArray(attendees) || attendees.length === 0) {
    return "None listed";
  }
  return attendees
    .map((a) => {
      if (typeof a === "string") return a;
      if (!a || typeof a !== "object") return "";
      const name = typeof a.name === "string" ? a.name.trim() : "";
      const email =
        typeof a.email === "string" && a.email.trim()
          ? ` <${a.email.trim()}>`
          : "";
      const role =
        typeof a.role === "string" && a.role.trim()
          ? ` (${a.role.trim()})`
          : "";
      return `${name}${email}${role}`.trim();
    })
    .filter(Boolean)
    .join(", ");
}

function buildPrompt(job) {
  const attendeesText = formatAttendees(job.attendees);
  const titleText = job.title || "Untitled Meeting";
  const transcriptText = (job.transcript || "").trim();

  return [
    "You are an expert executive assistant and CRM analyst.",
    "Analyze the meeting transcript below. The transcript may be in English, Hindi, or code-mixed Hinglish (Romanized Hindi + English, e.g., 'haan', 'kal tak bhej denge', 'pricing pe discount chahiye', 'toh', 'warna', 'abhi tak').",
    "Accurately preserve all commitments, numbers, pricing, dates, owners, and technical requirements in clear, professional business English.",
    "GROUNDING RULES (strict): Use ONLY what the transcript says. Never invent owners, dates, numbers, names or commitments. Copy every number, amount, percentage, date and proper name verbatim. Preserve Hinglish names/terms as spoken. If an owner is not stated, use \"Not stated\"; if a due date is not stated, use \"Not stated\" — never guess or infer a date. Resolve relative dates (kal, tomorrow, Friday) ONLY against the meeting date given below; if no meeting date is given, keep the relative wording. Decisions = only things explicitly agreed/decided, not proposals or questions. Anything unresolved, deferred or asked-but-unanswered goes in openQuestions, not decisions. If a passage is unclear or possibly mistranscribed, flag it in openQuestions as \"Uncertain: ...\" instead of guessing.",
    "",
    "Output ONLY valid JSON (no markdown code fences, no commentary, no extra text before or after the JSON object) matching this exact schema:",
    "{",
    '  "summary": "MOM in order: decisions first, then action items with owner + due date, then open questions; 3-6 sentences, clear business English",',
    '  "decisions": ["Concrete decision or agreement reached"],',
    '  "openQuestions": ["Unresolved question, deferred item, or Uncertain: unclear passage"],',
    '  "actionItems": [',
    '    { "task": "Specific action item", "owner": "Owner name or Not stated", "dueDate": "YYYY-MM-DD or Not stated" }',
    "  ],",
    '  "followUpEmail": {',
    '    "subject": "Concise follow-up email subject",',
    '    "body": "Professional follow-up email body recapping decisions and next steps"',
    "  }",
    "}",
    "",
    `Meeting Title: ${titleText}`,
    `Attendees: ${attendeesText}`,
    ...(job.date ? [`Meeting date: ${job.date}`] : []),
    ...(job.agenda ? [`Agenda: ${job.agenda}`] : []),
    "",
    "Transcript:",
    transcriptText || "(Empty transcript)",
  ].join("\n");
}

function runAntigravityCli(prompt) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      AGY_BIN,
      ["--dangerously-skip-permissions", "-p", prompt],
      {
        stdio: ["ignore", "pipe", "pipe"],
      }
    );

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => { try { child.kill("SIGKILL"); } catch {} }, 10_000).unref();
    }, AGY_TIMEOUT_MS);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`Antigravity CLI timed out after ${AGY_TIMEOUT_MS}ms`));
        return;
      }
      if (code !== 0) {
        reject(
          new Error(
            `Antigravity CLI exited with code ${code}: ${stderr.trim() || stdout.trim()}`
          )
        );
        return;
      }
      resolve(stdout);
    });
  });
}

function stripCodeFences(raw) {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fencedMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch) {
    return fencedMatch[1].trim();
  }
  return withoutThink;
}

function extractJsonFromStdout(stdout) {
  const cleaned = stripCodeFences(stdout);
  try {
    return JSON.parse(cleaned);
  } catch {
    // Fallback: find balanced JSON object within stdout
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      const candidate = cleaned.slice(start, end + 1);
      return JSON.parse(candidate);
    }
    throw new Error("Could not locate valid JSON object in agy stdout.");
  }
}

function normalizeSummaryPayload(raw, fallbackTitle) {
  const obj = raw && typeof raw === "object" ? raw : {};

  const summary =
    typeof obj.summary === "string" && obj.summary.trim()
      ? obj.summary.trim()
      : "No summary could be generated from the transcript.";

  const decisions = Array.isArray(obj.decisions)
    ? obj.decisions
        .filter((d) => typeof d === "string" && d.trim().length > 0)
        .map((d) => d.trim())
    : [];

  const openQuestions = Array.isArray(obj.openQuestions)
    ? obj.openQuestions.filter((d) => typeof d === "string" && d.trim().length > 0).map((d) => d.trim())
    : [];
  const actionItems = Array.isArray(obj.actionItems)
    ? obj.actionItems
        .filter((item) => item && typeof item === "object")
        .map((item) => ({
          task: typeof item.task === "string" ? item.task.trim() : "",
          owner:
            typeof item.owner === "string" && item.owner.trim()
              ? item.owner.trim()
              : "Unassigned",
          dueDate:
            typeof item.dueDate === "string" && item.dueDate.trim()
              ? item.dueDate.trim()
              : "TBD",
        }))
        .filter((item) => item.task.length > 0)
    : [];

  const rawEmail =
    obj.followUpEmail && typeof obj.followUpEmail === "object"
      ? obj.followUpEmail
      : {};

  const followUpEmail = {
    subject:
      typeof rawEmail.subject === "string" && rawEmail.subject.trim()
        ? rawEmail.subject.trim()
        : `Follow-up: ${fallbackTitle || "Meeting Recap"}`,
    body:
      typeof rawEmail.body === "string" && rawEmail.body.trim()
        ? rawEmail.body.trim()
        : "Hi team,\n\nThank you for joining today's meeting. Please find the summary and next steps above.\n\nBest regards,",
  };

  return { summary, decisions, openQuestions, actionItems, followUpEmail };
}

async function fetchPendingJobs() {
  const res = await fetch(`${CRM_URL}/api/jobs/pending`, {
    method: "GET",
    headers: { "x-worker-token": WORKER_TOKEN },
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GET /api/jobs/pending failed (${res.status}): ${text}`);
  }

  const data = await res.json();
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.meetings)) return data.meetings;
  if (Array.isArray(data?.jobs)) return data.jobs;
  return [];
}

async function completeJob(id, payload) {
  const res = await fetch(
    `${CRM_URL}/api/jobs/${encodeURIComponent(id)}/complete`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-worker-token": WORKER_TOKEN,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `POST /api/jobs/${id}/complete failed (${res.status}): ${text}`
    );
  }
}

const jobFailures = new Map(); // id -> { count, nextRetryAt }

const WORKER_PROVIDER_TIMEOUT_MS = Number(
  process.env.AI_PROVIDER_TIMEOUT_MS || 25_000
);

const WORKER_FALLBACK_PROVIDERS = [
  {
    id: "groq:openai/gpt-oss-120b",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    model: "openai/gpt-oss-120b",
    envKey: "GROQ_API_KEY",
  },
  {
    id: "nvidia-nim:nvidia/nemotron-3-ultra-550b-a55b",
    endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
    model: "nvidia/nemotron-3-ultra-550b-a55b",
    envKey: "NVIDIA_API_KEY",
  },
  {
    id: "nvidia-nim:meta/llama-3.3-70b-instruct",
    endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
    model: "meta/llama-3.3-70b-instruct",
    envKey: "NVIDIA_API_KEY",
  },
  {
    id: "openrouter:nvidia/nemotron-3-ultra-550b-a55b:free",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    model: "nvidia/nemotron-3-ultra-550b-a55b:free",
    envKey: "OPENROUTER_API_KEY",
    extraHeaders: {
      "HTTP-Referer": "https://meeting-crm.local",
      "X-Title": "Relay Meeting CRM Worker",
    },
  },
];

async function runFallbackChain(prompt, fallbackTitle) {
  for (const provider of WORKER_FALLBACK_PROVIDERS) {
    const apiKey = (process.env[provider.envKey] || "").trim();
    if (!apiKey) continue;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WORKER_PROVIDER_TIMEOUT_MS);
    try {
      const res = await fetch(provider.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          ...(provider.extraHeaders || {}),
        },
        body: JSON.stringify({
          model: provider.model,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content:
                "You output strictly valid JSON with keys summary, decisions, openQuestions, actionItems, followUpEmail.",
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: controller.signal,
      });
      const rawText = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 200)}`);
      }
      const data = JSON.parse(rawText);
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new Error("Empty completion content.");
      }
      const parsed = extractJsonFromStdout(content);
      if (typeof parsed?.summary !== "string" || !parsed.summary.trim()) {
        throw new Error("Missing summary field in model output.");
      }
      const normalized = normalizeSummaryPayload(parsed, fallbackTitle);
      return { ...normalized, summaryProvider: provider.id };
    } catch (err) {
      console.warn(
        `[worker] Fallback provider ${provider.id} failed:`,
        err instanceof Error ? err.message : err
      );
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function processCycle() {
  try {
    const jobs = await fetchPendingJobs();
    if (jobs.length > 0) {
      console.log(`[worker] Found ${jobs.length} pending meeting(s).`);
    }

    for (const job of jobs) {
      if (shuttingDown) break;
      if (!job.transcript || !job.transcript.trim()) {
        console.log(`[worker] Skipping ${job.id}: empty transcript.`);
        continue;
      }
      const failure = jobFailures.get(job.id);
      if (failure && Date.now() < failure.nextRetryAt) {
        continue; // in backoff cooldown, do not burn Antigravity quota
      }
      console.log(`[worker] Summarizing ${job.id} ("${job.title}")...`);
      try {
        const prompt = buildPrompt(job);
        let completedPayload;
        try {
          const stdout = await runAntigravityCli(prompt);
          const parsed = extractJsonFromStdout(stdout);
          const normalized = normalizeSummaryPayload(parsed, job.title);
          completedPayload = { ...normalized, summaryProvider: "antigravity" };
        } catch (agyErr) {
          console.warn(
            `[worker] Antigravity failed for ${job.id}, trying fallback APIs if configured:`,
            agyErr instanceof Error ? agyErr.message : agyErr
          );
          const fallbackPayload = await runFallbackChain(prompt, job.title);
          if (!fallbackPayload) {
            throw agyErr;
          }
          completedPayload = fallbackPayload;
        }
        await completeJob(job.id, completedPayload);
        jobFailures.delete(job.id);
        console.log(
          `[worker] Completed ${job.id} via ${completedPayload.summaryProvider}.`
        );
      } catch (jobErr) {
        const count = (jobFailures.get(job.id)?.count ?? 0) + 1;
        const cooldownMs = count >= 8 ? 24 * 60 * 60_000 : Math.min(2 * 60_000 * 2 ** (count - 1), 30 * 60_000);
        if (count === 8) console.error(`[worker] DEAD-LETTER ${job.id}: 8 failures, backing off 24h. Needs manual check.`);
        jobFailures.set(job.id, { count, nextRetryAt: Date.now() + cooldownMs });
        console.error(
          `[worker] Failed processing ${job.id} (attempt ${count}, retry in ${Math.round(cooldownMs / 60000)} min):`,
          jobErr instanceof Error ? jobErr.message : jobErr
        );
      }
    }
  } catch (err) {
    console.error(
      "[worker] Job check error:",
      err instanceof Error ? err.message : err
    );
  }
}

async function triggerProcessing() {
  if (shuttingDown) return;
  if (cycleRunning) {
    cycleQueued = true;
    return;
  }
  cycleRunning = true;
  try {
    do {
      cycleQueued = false;
      await processCycle();
    } while (cycleQueued && !shuttingDown);
  } finally {
    cycleRunning = false;
  }
}

function handleNtfyLine(line) {
  let event;
  try {
    event = JSON.parse(line);
  } catch (err) {
    console.warn(
      "[worker] Ignoring malformed ntfy JSON line:",
      err instanceof Error ? err.message : err
    );
    return;
  }

  if (event?.event === "open") {
    streamAttempt = 0;
    console.log("[worker] Trigger stream connected.");
    return;
  }

  if (event?.event === "message") {
    console.log("[worker] Trigger event received; checking pending jobs...");
    void triggerProcessing();
  }
}

async function consumeTriggerStream() {
  streamAbortController = new AbortController();
  let inactivityTimer = null;
  let timedOut = false;

  const resetInactivityTimer = () => {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    inactivityTimer = setTimeout(() => {
      timedOut = true;
      streamAbortController?.abort();
    }, STREAM_INACTIVITY_TIMEOUT_MS);
  };

  resetInactivityTimer();

  try {
    const res = await fetch(NTFY_STREAM_URL, {
      method: "GET",
      signal: streamAbortController.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`ntfy stream returned HTTP ${res.status}: ${text}`);
    }
    if (!res.body) {
      throw new Error("ntfy stream response had no body.");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    try {
      while (!shuttingDown) {
        const { value, done } = await reader.read();
        resetInactivityTimer();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed) {
            handleNtfyLine(trimmed);
          }
        }
      }
      const trailing = (buffer + decoder.decode()).trim();
      if (trailing) {
        handleNtfyLine(trailing);
      }
    } finally {
      reader.releaseLock();
    }
  } catch (err) {
    if (timedOut) {
      throw new Error("ntfy stream timed out due to inactivity.");
    }
    throw err;
  } finally {
    if (inactivityTimer) clearTimeout(inactivityTimer);
    streamAbortController = null;
  }
}

function sleepWithShutdown(ms) {
  if (shuttingDown) return Promise.resolve();
  return new Promise((resolve) => {
    reconnectResolve = resolve;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectResolve = null;
      resolve();
    }, ms);
  });
}

async function subscribeLoop() {
  while (!shuttingDown) {
    try {
      await consumeTriggerStream();
      if (shuttingDown) break;
      console.warn("[worker] Trigger stream ended unexpectedly.");
    } catch (err) {
      if (shuttingDown) break;
      console.error(
        "[worker] Trigger stream error:",
        err instanceof Error ? err.message : err
      );
    }

    const delayMs = Math.min(1_000 * 2 ** streamAttempt, 60_000);
    streamAttempt += 1;
    console.log(
      `[worker] Reconnecting trigger stream in ${Math.round(delayMs / 1000)}s...`
    );
    await sleepWithShutdown(delayMs);
  }
}

function shutdown(signal) {
  console.log(`[worker] Received ${signal}, shutting down...`);
  shuttingDown = true;
  if (safetyTimer) clearInterval(safetyTimer);
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (reconnectResolve) {
    reconnectResolve();
    reconnectResolve = null;
  }
  if (streamAbortController) {
    streamAbortController.abort();
  }
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

console.log(
  `[worker] Started. Subscribing to ${NTFY_STREAM_URL} (safety re-check every 15m) using ${AGY_BIN}.`
);
void triggerProcessing();
safetyTimer = setInterval(() => {
  void triggerProcessing();
}, SAFETY_RECHECK_INTERVAL_MS);
void subscribeLoop();
