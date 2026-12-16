import { recordAgentActivity } from "@/lib/activity";
import {
  agentError,
  agentOk,
  requireAgentAuth,
  resolveAgentActor,
} from "@/lib/agent-api";
import { meetingStore } from "@/lib/storage";
import { buildTranscriptionPrompt, transcribeAudio } from "@/lib/transcribe";
import type { Meeting } from "@/lib/types";

/**
 * POST /api/agent/capture — token-authenticated Meet capture ingest.
 *
 * Modes:
 *  1. multipart: file=<audio>, title, meetLink, startedAt, attendees?
 *     (small recordings, under Vercel's ~4.5 MB body limit)
 *  2. JSON { blobUrl, title, meetLink, startedAt } for Blob uploads
 *  3. Chunked: POST /api/agent/capture/chunk then /finalize (long calls)
 *
 * Transcribes via Groq and creates the meeting as pending_summary so
 * the MOM pipeline fires exactly like phone recordings.
 */
export async function createCapturedMeeting(params: {
  audio: Blob;
  fileName?: string;
  title?: string;
  meetLink?: string;
  startedAt?: string;
  durationMinutes?: number;
  attendees?: Array<{ name: string; email?: string }>;
  actor: string;
}): Promise<{ meeting: Meeting; transcript: string }> {
  const result = await transcribeAudio(
    params.audio,
    params.fileName || "meet-recording.webm",
    buildTranscriptionPrompt(
      (params.attendees ?? []).map((a) => a.name),
      params.title
    )
  );
  if (!result.transcript.trim()) {
    throw new Error("Transcription returned empty text.");
  }
  const startedAt = params.startedAt
    ? new Date(params.startedAt)
    : new Date();
  const startIso = Number.isNaN(startedAt.getTime())
    ? new Date().toISOString()
    : startedAt.toISOString();
  const durationMinutes =
    params.durationMinutes && params.durationMinutes > 0
      ? Math.round(params.durationMinutes)
      : result.duration
        ? Math.max(1, Math.round(result.duration / 60))
        : 30;
  const title =
    params.title?.trim() ||
    `Google Meet ${new Date(startIso).toLocaleString("en-IN")}`;
  const meeting = await meetingStore.createMeeting({
    title,
    date: startIso,
    startsAt: startIso,
    endsAt: new Date(
      new Date(startIso).getTime() + durationMinutes * 60_000
    ).toISOString(),
    durationMinutes,
    meetLink: params.meetLink?.trim() || undefined,
    status: "pending_summary",
    attendees: params.attendees ?? [],
    transcript: result.transcript,
    cleanedTranscript: result.cleanedTranscript,
    summary: "",
    decisions: [],
    actionItems: [],
    followUpEmail: { subject: `Follow-up: ${title}`, body: "" },
    emailTimeline: [],
  });
  await recordAgentActivity({
    actor: params.actor,
    action: "capture_meeting",
    meetingId: meeting.id,
    detail: `Captured Meet recording "${title}" (${durationMinutes} min), MOM pending.`,
  }).catch(() => {});
  return { meeting, transcript: result.transcript };
}

export async function POST(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;
  const actor = resolveAgentActor(request);
  const contentType = request.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("application/json")) {
      const payload = (await request.json()) as {
        blobUrl?: string;
        fileName?: string;
        title?: string;
        meetLink?: string;
        startedAt?: string;
        durationMinutes?: number;
        attendees?: Array<{ name: string; email?: string }>;
      };
      if (!payload.blobUrl) return agentError("JSON body must include blobUrl.");
      const { get, del } = await import("@vercel/blob");
      const result = await get(payload.blobUrl, { access: "private" });
      if (!result || result.statusCode !== 200 || !result.stream) {
        return agentError("Could not read uploaded audio from Blob.", 502);
      }
      const audio = await new Response(result.stream).blob();
      const { meeting } = await createCapturedMeeting({
        audio,
        fileName: payload.fileName,
        title: payload.title,
        meetLink: payload.meetLink,
        startedAt: payload.startedAt,
        durationMinutes: payload.durationMinutes,
        attendees: payload.attendees,
        actor,
      });
      await del(payload.blobUrl).catch(() => {});
      return agentOk({ meeting, meetingUrl: `/meetings/${meeting.id}` }, 201);
    }

    const form = await request.formData();
    const entry = form.get("file") ?? form.get("audio");
    if (!(entry instanceof Blob) || entry.size === 0) {
      return agentError("Multipart body must include a non-empty file.");
    }
    const attendeesRaw = form.get("attendees");
    let attendees: Array<{ name: string; email?: string }> | undefined;
    if (typeof attendeesRaw === "string" && attendeesRaw.trim()) {
      try {
        const parsed = JSON.parse(attendeesRaw) as unknown;
        if (Array.isArray(parsed)) {
          attendees = parsed.filter(
            (a): a is { name: string; email?: string } =>
              Boolean(a && typeof a === "object" && "name" in a)
          );
        }
      } catch {
        attendees = undefined;
      }
    }
    const durationRaw = Number(form.get("durationMinutes"));
    const { meeting } = await createCapturedMeeting({
      audio: entry,
      fileName: entry instanceof File ? entry.name : undefined,
      title: String(form.get("title") ?? "") || undefined,
      meetLink: String(form.get("meetLink") ?? "") || undefined,
      startedAt: String(form.get("startedAt") ?? "") || undefined,
      durationMinutes: Number.isFinite(durationRaw) ? durationRaw : undefined,
      attendees,
      actor,
    });
    return agentOk({ meeting, meetingUrl: `/meetings/${meeting.id}` }, 201);
  } catch (err) {
    return agentError(
      err instanceof Error ? err.message : "Capture failed.",
      502
    );
  }
}
