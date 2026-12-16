const GROQ_TRANSCRIBE_URL =
  "https://api.groq.com/openai/v1/audio/transcriptions";
/** Full large-v3: Groq-reported WER 10.3% vs turbo's 12%, better on
 *  Hinglish code-switching, names and numbers. Same free-tier limits
 *  (20 RPM, 2,000 RPD, 7,200 audio-sec/hr, 28,800/day, 25 MB/file). */
export const GROQ_WHISPER_MODEL = "whisper-large-v3";
export const GROQ_WHISPER_FALLBACK_MODEL = "whisper-large-v3-turbo";
export const MAX_AUDIO_BYTES = 24 * 1024 * 1024;

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export interface TranscriptionResult {
  /** Raw model output, never edited. */
  transcript: string;
  /** Same words, paragraphed by segment with [mm:ss] turn hints on
   *  pauses. Formatting only; no content added or removed. */
  cleanedTranscript: string;
  segments: TranscriptSegment[];
  language: string | null;
  duration: number | null;
  model: string;
}

const DOMAIN_TERMS =
  "GSTIN, EMD, auction, KPI, MOM, " +
  "Hyderabad, Bengaluru, Mumbai, " +
  "Kondapur, Ahmedabad, rupees, lakh, crore, MT, polymer, PET, scrap";

/** Whisper prompt (<=224 tokens): vocabulary + style primer. Attendee
 *  names first, they are what the model most often mangles. */
export function buildTranscriptionPrompt(
  attendeeNames: string[] = [],
  title?: string | null
): string {
  const people = attendeeNames.filter(Boolean).slice(0, 12).join(", ");
  return [
    title ? `Meeting: ${title}.` : "Business meeting.",
    people ? `Speakers may include ${people}.` : "",
    "Speech is English mixed with Hindi (Hinglish). Transcribe exactly as spoken, keep Hindi words in Roman script, accurate punctuation, numbers and amounts verbatim.",
    `Terms: ${DOMAIN_TERMS}.`,
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 900);
}

function formatStamp(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `[${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}]`;
}

/** Paragraph segments; a >2.5s pause likely marks a speaker change. */
export function cleanTranscript(
  segments: TranscriptSegment[],
  raw: string
): string {
  if (!segments.length) return raw.trim();
  const paragraphs: string[] = [];
  let current = "";
  let prevEnd: number | null = null;
  for (const seg of segments) {
    const text = seg.text.trim();
    if (!text) continue;
    if (prevEnd !== null && seg.start - prevEnd > 2.5 && current) {
      paragraphs.push(current.trim());
      current = `${formatStamp(seg.start)} ${text}`;
    } else {
      current = current ? `${current} ${text}` : `${formatStamp(seg.start)} ${text}`;
    }
    prevEnd = seg.end;
  }
  if (current.trim()) paragraphs.push(current.trim());
  return paragraphs.join("\n\n");
}

async function callGroq(
  audio: Blob,
  fileName: string,
  prompt: string,
  model: string,
  apiKey: string
): Promise<TranscriptionResult> {
  const form = new FormData();
  form.append("file", audio, fileName);
  form.append("model", model);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");
  form.append("timestamp_granularities[]", "word");
  form.append("temperature", "0");
  // No language field: auto-detect, Hinglish switches mid-sentence.
  form.append("prompt", prompt);
  const res = await fetch(GROQ_TRANSCRIBE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(150_000),
  });
  const rawText = await res.text();
  if (!res.ok) {
    let message = `Groq transcription failed (${res.status})`;
    try {
      const parsed = JSON.parse(rawText) as { error?: { message?: string } };
      if (parsed?.error?.message) message = parsed.error.message;
    } catch {
      if (rawText) message = rawText.slice(0, 300);
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const data = JSON.parse(rawText) as {
    text?: string;
    language?: string;
    duration?: number;
    segments?: Array<{ start: number; end: number; text: string }>;
  };
  const segments: TranscriptSegment[] = (data.segments ?? []).map((s) => ({
    start: s.start,
    end: s.end,
    text: s.text,
  }));
  const transcript = data.text ?? "";
  return {
    transcript,
    cleanedTranscript: cleanTranscript(segments, transcript),
    segments,
    language: data.language ?? null,
    duration: typeof data.duration === "number" ? data.duration : null,
    model,
  };
}

/** Shared Groq Whisper call used by /api/transcribe and /api/agent/capture. */
export async function transcribeAudio(
  audio: Blob,
  fileName = "recording.webm",
  promptHint?: string | null
): Promise<TranscriptionResult> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("Transcription is not configured on the server yet. Ask the admin to set the transcription key, then retry — your recording is kept.");
  if (!audio || audio.size === 0) throw new Error("No non-empty audio provided.");
  if (audio.size > MAX_AUDIO_BYTES) {
    throw new Error(
      "Audio file is over 24 MB, above the Groq Whisper limit. Record in the app (it segments long meetings) or split the file."
    );
  }
  const prompt = promptHint?.trim() || buildTranscriptionPrompt();
  try {
    return await callGroq(audio, fileName, prompt, GROQ_WHISPER_MODEL, apiKey);
  } catch (err) {
    const status = (err as { status?: number }).status;
    // Rate-limited or model-side failure: turbo shares the same free
    // limits but is a separate queue; a transcript beats an error.
    if (status === 429) {
      throw new Error("Transcription rate limit hit (free tier). Wait a minute and tap Transcribe again — your recording is kept.");
    }
    if (status === undefined || status >= 500) {
      // Transient network / provider failure: one fallback attempt.
      return callGroq(audio, fileName, prompt, GROQ_WHISPER_FALLBACK_MODEL, apiKey);
    }
    throw err;
  }
}
