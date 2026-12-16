import { agentError, agentOk, requireAgentAuth } from "@/lib/agent-api";

/**
 * POST /api/agent/capture/chunk — one part of a long recording.
 * Parts land in private Blob storage; /finalize concatenates them.
 * Each part stays under Vercel's ~4.5 MB function body limit, which
 * lifts the old ~18-minute cap (24 MB Groq limit ≈ 100 min at 32 kbps).
 */
export async function POST(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;
  try {
    const form = await request.formData();
    const uploadId = String(form.get("uploadId") ?? "").trim();
    const index = Number(form.get("index"));
    const total = Number(form.get("total"));
    const entry = form.get("file") ?? form.get("audio");
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(uploadId)) {
      return agentError("Valid uploadId is required.");
    }
    if (!Number.isInteger(index) || !Number.isInteger(total) || index < 0 || index >= total || total > 64) {
      return agentError("Valid index/total are required.");
    }
    if (!(entry instanceof Blob) || entry.size === 0) {
      return agentError("Chunk file is required.");
    }
    if (entry.size > 4 * 1024 * 1024) {
      return agentError("Chunk too large (max 4 MB per part).", 413);
    }
    const { put } = await import("@vercel/blob");
    const blob = await put(
      `capture-parts/${uploadId}/${String(index).padStart(4, "0")}.part`,
      entry,
      { access: "private", addRandomSuffix: false, allowOverwrite: true }
    );
    return agentOk({ uploadId, index, total, url: blob.url });
  } catch (err) {
    return agentError(
      err instanceof Error ? err.message : "Chunk upload failed.",
      502
    );
  }
}
