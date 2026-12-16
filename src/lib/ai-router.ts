import { after } from "next/server";
import { recordAgentActivity } from "./activity";
import { meetingStore } from "./storage";
import type { ActionItem, Attendee, FollowUpEmail, Meeting } from "./types";

const DEFAULT_PROVIDER_TIMEOUT_MS = Number(
  process.env.AI_PROVIDER_TIMEOUT_MS || 25_000
);
export const STALE_PENDING_THRESHOLD_MS = 3 * 60_000; // 3 minutes
const FAILURE_COOLDOWN_MS = 3 * 60_000;

export interface SummaryMeta {
  title?: string;
  attendees?: Attendee[] | string[];
  agenda?: string;
  date?: string;
}

export interface SummarisedActionItem {
  task: string;
  owner: string;
  dueDate: string;
}

export interface SummarisedMeetingPayload {
  summary: string;
  decisions: string[];
  openQuestions: string[];
  actionItems: SummarisedActionItem[];
  followUpEmail: FollowUpEmail;
  summaryProvider: string;
}

interface ProviderConfig {
  id: string;
  label: string;
  endpoint: string;
  model: string;
  envKey: "GROQ_API_KEY" | "NVIDIA_API_KEY" | "OPENROUTER_API_KEY";
  extraHeaders?: Record<string, string>;
}

const FALLBACK_PROVIDERS: ProviderConfig[] = [
  {
    id: "groq:openai/gpt-oss-120b",
    label: "Groq",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    model: "openai/gpt-oss-120b",
    envKey: "GROQ_API_KEY",
  },
  {
    id: "nvidia-nim:nvidia/nemotron-3-ultra-550b-a55b",
    label: "NVIDIA NIM (Nemotron Ultra)",
    endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
    model: "nvidia/nemotron-3-ultra-550b-a55b",
    envKey: "NVIDIA_API_KEY",
  },
  {
    id: "nvidia-nim:meta/llama-3.3-70b-instruct",
    label: "NVIDIA NIM (Llama 3.3 70B)",
    endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
    model: "meta/llama-3.3-70b-instruct",
    envKey: "NVIDIA_API_KEY",
  },
  {
    id: "openrouter:nvidia/nemotron-3-ultra-550b-a55b:free",
    label: "OpenRouter (Free)",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    model: "nvidia/nemotron-3-ultra-550b-a55b:free",
    envKey: "OPENROUTER_API_KEY",
    extraHeaders: {
      "HTTP-Referer": "https://meeting-crm.local",
      "X-Title": "Relay Meeting CRM",
    },
  },
];

export function getFallbackProviderStatuses(): Array<{
  id: string;
  label: string;
  model: string;
  envKey: string;
  configured: boolean;
}> {
  return FALLBACK_PROVIDERS.map((p) => ({
    id: p.id,
    label: p.label,
    model: p.model,
    envKey: p.envKey,
    configured: Boolean(process.env[p.envKey]?.trim()),
  }));
}

export function hasAnyFallbackProviderConfigured(): boolean {
  return FALLBACK_PROVIDERS.some((p) => Boolean(process.env[p.envKey]?.trim()));
}

function formatAttendeesForPrompt(attendees?: Attendee[] | string[]): string {
  if (!Array.isArray(attendees) || attendees.length === 0) {
    return "None listed";
  }
  return (
    attendees
      .map((a) => {
        if (typeof a === "string") return a.trim();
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
      .join(", ") || "None listed"
  );
}

export function buildSummaryPrompt(transcript: string, meta?: SummaryMeta): string {
  const titleText = meta?.title?.trim() || "Untitled Meeting";
  const attendeesText = formatAttendeesForPrompt(meta?.attendees);
  const agendaText = meta?.agenda?.trim();
  const dateText = meta?.date?.trim();

  const lines = [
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
  ];

  if (dateText) lines.push(`Date: ${dateText}`);
  if (agendaText) lines.push(`Agenda: ${agendaText}`);

  lines.push("", "Transcript:", transcript.trim() || "(Empty transcript)");
  return lines.join("\n");
}

function stripReasoningAndFences(raw: string): string {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fencedMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch) {
    return fencedMatch[1].trim();
  }
  return withoutThink;
}

function extractJsonObject(raw: string): unknown {
  const cleaned = stripReasoningAndFences(raw);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("Model output did not contain a valid JSON object.");
  }
}

function normalizeSummaryResult(
  raw: unknown,
  fallbackTitle: string | undefined,
  providerId: string
): SummarisedMeetingPayload {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const summary =
    typeof obj.summary === "string" && obj.summary.trim()
      ? obj.summary.trim()
      : "";
  if (!summary) {
    throw new Error("Model JSON response was missing a non-empty summary.");
  }

  const decisions = Array.isArray(obj.decisions)
    ? obj.decisions
        .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
        .map((d) => d.trim())
    : [];

  const openQuestions = Array.isArray(obj.openQuestions)
    ? obj.openQuestions.filter((d): d is string => typeof d === "string" && d.trim().length > 0).map((d) => d.trim())
    : [];
  const actionItems: SummarisedActionItem[] = Array.isArray(obj.actionItems)
    ? obj.actionItems
        .filter(
          (item): item is Record<string, unknown> =>
            typeof item === "object" && item !== null
        )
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
      ? (obj.followUpEmail as Record<string, unknown>)
      : {};

  const followUpEmail: FollowUpEmail = {
    subject:
      typeof rawEmail.subject === "string" && rawEmail.subject.trim()
        ? rawEmail.subject.trim()
        : `Follow-up: ${fallbackTitle?.trim() || "Meeting Recap"}`,
    body:
      typeof rawEmail.body === "string" && rawEmail.body.trim()
        ? rawEmail.body.trim()
        : "Hi team,\n\nThank you for joining today's meeting. Please find the summary and next steps above.\n\nBest regards,",
  };

  return {
    summary,
    decisions,
    openQuestions,
    actionItems,
    followUpEmail,
    summaryProvider: providerId,
  };
}

async function callOpenAiCompatibleProvider(
  provider: ProviderConfig,
  apiKey: string,
  prompt: string,
  fallbackTitle?: string
): Promise<SummarisedMeetingPayload> {
  const controller = new AbortController();
  const timeoutMs = Number.isFinite(DEFAULT_PROVIDER_TIMEOUT_MS)
    ? Math.max(5_000, DEFAULT_PROVIDER_TIMEOUT_MS)
    : 25_000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const startedAt = Date.now();
  try {
    const res = await fetch(provider.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...(provider.extraHeaders ?? {}),
      },
      body: JSON.stringify({
        model: provider.model,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You output strictly valid JSON with keys summary, decisions, openQuestions, actionItems, followUpEmail. Never wrap in markdown or commentary.",
          },
          {
            role: "user",
            content: prompt,
          },
        ],
      }),
      signal: controller.signal,
    });

    const rawBody = await res.text();
    if (!res.ok) {
      throw new Error(
        `HTTP ${res.status}: ${rawBody.slice(0, 300) || res.statusText}`
      );
    }

    const parsedResponse = JSON.parse(rawBody) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = parsedResponse.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("Empty completion content returned by provider.");
    }

    const extracted = extractJsonObject(content);
    const normalized = normalizeSummaryResult(
      extracted,
      fallbackTitle,
      provider.id
    );
    console.log(
      `[ai-router] Summarised via ${provider.id} in ${Date.now() - startedAt}ms`
    );
    return normalized;
  } catch (err) {
    const reason =
      err instanceof Error
        ? err.name === "AbortError"
          ? `Timed out after ${timeoutMs}ms`
          : err.message
        : String(err);
    console.error(
      `[ai-router] Provider ${provider.id} failed after ${Date.now() - startedAt}ms: ${reason}`
    );
    throw new Error(`${provider.id}: ${reason}`);
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Shared multi-provider AI summarisation router.
 * Fallback chain:
 *  1. Groq Chat Completions (openai/gpt-oss-120b, GROQ_API_KEY)
 *  2. NVIDIA NIM (nvidia/nemotron-3-ultra-550b-a55b, NVIDIA_API_KEY)
 *  3. NVIDIA NIM fallback (meta/llama-3.3-70b-instruct, NVIDIA_API_KEY)
 *  4. OpenRouter free (nvidia/nemotron-3-ultra-550b-a55b:free, OPENROUTER_API_KEY)
 * Providers whose environment key is unset are skipped cleanly.
 */
export async function summariseMeeting(
  transcript: string,
  meta?: SummaryMeta
): Promise<SummarisedMeetingPayload> {
  if (!transcript || !transcript.trim()) {
    throw new Error("Cannot summarise an empty transcript.");
  }

  const prompt = buildSummaryPrompt(transcript, meta);
  const errors: string[] = [];
  let attempted = 0;

  for (const provider of FALLBACK_PROVIDERS) {
    const apiKey = process.env[provider.envKey]?.trim();
    if (!apiKey) {
      continue;
    }
    attempted += 1;
    try {
      return await callOpenAiCompatibleProvider(
        provider,
        apiKey,
        prompt,
        meta?.title
      );
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (attempted === 0) {
    throw new Error(
      "No AI fallback provider API keys are configured (GROQ_API_KEY, NVIDIA_API_KEY, or OPENROUTER_API_KEY)."
    );
  }

  throw new Error(
    `All configured AI fallback providers failed: ${errors.join(" | ")}`
  );
}

const inFlightFallbacks = new Set<string>();
const failedCooldowns = new Map<string, number>();

export async function summariseAndPersistMeeting(
  meeting: Meeting
): Promise<{ meeting: Meeting; provider: string }> {
  const result = await summariseMeeting(meeting.transcript, {
    title: meeting.title,
    attendees: meeting.attendees,
    agenda: meeting.agenda,
    date: meeting.startsAt || meeting.date,
  });

  const stamp = Date.now();
  const actionItems: ActionItem[] = result.actionItems.map((item, idx) => ({
    id: `ai-${meeting.id}-${stamp}-${idx + 1}`,
    task: item.task,
    owner: item.owner,
    dueDate: item.dueDate,
    completed: false,
  }));

  const updated = await meetingStore.updateMeeting(meeting.id, {
    summary: result.summary,
    decisions: result.decisions,
    openQuestions: result.openQuestions,
    actionItems,
    followUpEmail: result.followUpEmail,
    status: "completed",
    summaryProvider: result.summaryProvider,
  });

  if (!updated) {
    throw new Error(`Meeting ${meeting.id} disappeared before summary could be saved.`);
  }

  return { meeting: updated, provider: result.summaryProvider };
}

/**
 * Automatically triggers the app-side AI fallback chain for any pending_summary
 * meeting older than 3 minutes. Non-blocking via Next.js `after()` when inside
 * a request context, with in-flight deduplication and failure cooldowns.
 */
export function scheduleStalePendingFallbacks(meetings: Meeting[]): string[] {
  if (!hasAnyFallbackProviderConfigured()) {
    return [];
  }

  const now = Date.now();
  // Reaper: a platform kill mid-summarise leaves status=processing
  // forever (worker and fallback both skip it). Reset stale ones.
  for (const m of meetings) {
    if (m.status === "processing" && !inFlightFallbacks.has(m.id)) {
      const since = new Date(m.updatedAt || m.createdAt).getTime();
      if (!Number.isNaN(since) && now - since > 10 * 60_000) {
        m.status = "pending_summary";
        void meetingStore.updateMeeting(m.id, { status: "pending_summary" }).catch(() => {});
      }
    }
  }
  const staleTargets = meetings.filter((m) => {
    if (m.status !== "pending_summary") return false;
    if (!m.transcript || !m.transcript.trim()) return false;
    if (inFlightFallbacks.has(m.id)) return false;
    const cooldownUntil = failedCooldowns.get(m.id) ?? 0;
    if (now < cooldownUntil) return false;

    const pendingSince = new Date(m.updatedAt || m.createdAt).getTime();
    if (Number.isNaN(pendingSince)) return false;
    return now - pendingSince >= STALE_PENDING_THRESHOLD_MS;
  });

  if (staleTargets.length === 0) {
    return [];
  }

  for (const target of staleTargets) {
    inFlightFallbacks.add(target.id);
  }

  const runBatch = async () => {
    for (const target of staleTargets.slice(0, 5)) {
      try {
        const latest = await meetingStore.getMeetingById(target.id);
        if (!latest || latest.status !== "pending_summary") {
          continue;
        }
        await meetingStore.updateMeeting(latest.id, { status: "processing" });
        const { meeting: summarised, provider } =
          await summariseAndPersistMeeting(latest);
        await recordAgentActivity({
          actor: "system",
          action: "summarise_meeting",
          meetingId: latest.id,
          detail: `Auto-fallback summarised "${summarised.title}" via ${provider}`,
        });
        failedCooldowns.delete(latest.id);
        console.log(
          `[ai-router] Auto-fallback completed stale pending job ${latest.id}.`
        );
      } catch (err) {
        failedCooldowns.set(target.id, Date.now() + FAILURE_COOLDOWN_MS);
        console.error(
          `[ai-router] Auto-fallback failed for ${target.id}:`,
          err instanceof Error ? err.message : err
        );
        // Revert to pending_summary so worker or manual retry can still pick it up
        const latest = await meetingStore.getMeetingById(target.id);
        if (latest && latest.status === "processing") {
          await meetingStore.updateMeeting(target.id, {
            status: "pending_summary",
          });
        }
      } finally {
        inFlightFallbacks.delete(target.id);
      }
    }
  };

  try {
    after(runBatch);
  } catch {
    void runBatch();
  }

  return staleTargets.map((m) => m.id);
}
