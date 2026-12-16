import {
  agentError,
  agentOk,
  requireAgentAuth,
  resolveAgentActor,
} from "@/lib/agent-api";
import { createCapturedMeeting } from "../route";

export const maxDuration = 300;

/** POST /api/agent/capture/finalize — join chunks, transcribe, create meeting. */
export async function POST(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;
  const actor = resolveAgentActor(request);
  let partUrls: string[] = [];
  try {
    const payload = (await request.json()) as {
      uploadId?: string;
      total?: number;
      title?: string;
      meetLink?: string;
      startedAt?: string;
      durationMinutes?: number;
      attendees?: Array<{ name: string; email?: string }>;
    };
    const uploadId = payload.uploadId?.trim() ?? "";
    const total = Number(payload.total);
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(uploadId) || !Number.isInteger(total) || total < 1 || total > 64) {
      return agentError("Valid uploadId and total are required.");
    }
    const { list, get, del } = await import("@vercel/blob");
    const { blobs } = await list({ prefix: `capture-parts/${uploadId}/` });
    const byIndex = new Map<number, string>();
    for (const blob of blobs) {
      const match = blob.pathname.match(/(\d{4})\.part$/);
      if (match) byIndex.set(Number(match[1]), blob.url);
    }
    const missing = Array.from({ length: total }, (_, i) => i).filter((i) => !byIndex.has(i));
    if (missing.length) {
      return agentError(
        `Missing chunks ${missing.join(", ")} of ${total}. Re-upload the missing parts.`,
        409
      );
    }
    partUrls = Array.from(byIndex.values());
    const parts: Blob[] = [];
    for (let i = 0; i < total; i += 1) {
      const result = await get(byIndex.get(i)!, { access: "private" });
      if (!result || result.statusCode !== 200 || !result.stream) {
        return agentError(`Could not read chunk ${i}.`, 502);
      }
      parts.push(await new Response(result.stream).blob());
    }
    const audio = new Blob(parts, { type: "audio/webm" });
    const { meeting } = await createCapturedMeeting({
      audio,
      title: payload.title,
      meetLink: payload.meetLink,
      startedAt: payload.startedAt,
      durationMinutes: payload.durationMinutes,
      attendees: payload.attendees,
      actor,
    });
    return agentOk({ meeting, meetingUrl: `/meetings/${meeting.id}` }, 201);
  } catch (err) {
    return agentError(
      err instanceof Error ? err.message : "Finalize failed.",
      502
    );
  } finally {
    if (partUrls.length) {
      try { const { del } = await import("@vercel/blob"); await del(partUrls); } catch { /* orphan cleanup best-effort */ }
    }
  }
}
