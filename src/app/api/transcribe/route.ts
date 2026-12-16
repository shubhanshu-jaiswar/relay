import { NextResponse } from "next/server";

import { buildTranscriptionPrompt, transcribeAudio } from "@/lib/transcribe";

export const maxDuration = 300;

export async function POST(request: Request) {

  // Two input modes:
  // 1. multipart form with the audio file (small recordings, local dev)
  // 2. JSON { blobUrl, fileName, prompt } for large recordings uploaded
  //    straight from the browser to Vercel Blob, bypassing Vercel's
  //    ~4.5 MB function request-body limit. The blob is private and is
  //    deleted after transcription.
  let audioEntry: Blob | null = null;
  let blobUrlToDelete: string | null = null;
  let jsonFileName: string | null = null;
  let promptHint: unknown = null;

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    let payload: { blobUrl?: string; fileName?: string; prompt?: string };
    try {
      payload = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }
    if (!payload.blobUrl) {
      return NextResponse.json(
        { error: "JSON body must include blobUrl." },
        { status: 400 }
      );
    }
    try {
      const { get } = await import("@vercel/blob");
      const result = await get(payload.blobUrl, { access: "private" });
      if (!result || result.statusCode !== 200 || !result.stream) {
        return NextResponse.json(
          { error: "Could not read the uploaded audio from Blob storage." },
          { status: 502 }
        );
      }
      audioEntry = await new Response(result.stream).blob();
      blobUrlToDelete = payload.blobUrl;
      jsonFileName = payload.fileName ?? null;
      promptHint = payload.prompt ?? null;
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? `Blob read failed: ${err.message}`
              : "Blob read failed.",
        },
        { status: 502 }
      );
    }
  } else {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Expected multipart/form-data with an audio file." },
        { status: 400 }
      );
    }
    const entry = formData.get("file") ?? formData.get("audio");
    audioEntry = entry instanceof Blob ? entry : null;
    promptHint = formData.get("prompt");
    if (entry instanceof File && entry.name) jsonFileName = entry.name;
  }

  if (!audioEntry || audioEntry.size === 0) {
    return NextResponse.json(
      { error: "No non-empty audio file provided." },
      { status: 400 }
    );
  }

  if (audioEntry.size > 24 * 1024 * 1024) {
    return NextResponse.json(
      {
        error:
          "Audio file is over 24 MB, above the Groq Whisper limit. Record in the app (low bitrate) or split the file and upload parts.",
      },
      { status: 413 }
    );
  }

  const fileName = jsonFileName || "recording.webm";
  // Client may send a ready prompt, or attendee names + title to build one.
  const prompt =
    typeof promptHint === "string" && promptHint.trim().length > 0
      ? promptHint.trim()
      : buildTranscriptionPrompt();
  try {
    const result = await transcribeAudio(audioEntry, fileName, prompt);
    return NextResponse.json({
      transcript: result.transcript,
      cleanedTranscript: result.cleanedTranscript,
      segments: result.segments,
      language: result.language,
      duration: result.duration,
      model: result.model,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Transcription failed. Tap Transcribe to retry.";
    const status = (err as { status?: number }).status;
    return NextResponse.json(
      { error: message },
      { status: status && status >= 400 && status < 600 ? status : 502 }
    );
  } finally {
    if (blobUrlToDelete) {
      try {
        const { del } = await import("@vercel/blob");
        await del(blobUrlToDelete);
      } catch { /* private blob, random suffix */ }
    }
  }
}
