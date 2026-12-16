"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Mic,
  Square,
  Pause,
  Play,
  Upload,
  Sparkles,
  FileAudio,
  Plus,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  Save,
  ArrowRight,
  Clock,
  CalendarPlus,
} from "lucide-react";
import type { Attendee, Meeting } from "@/lib/types";
import {
  DEFAULT_MEETING_DURATION_MINUTES,
  toLocalDateKey,
  toLocalTimeInput,
} from "@/lib/format";

type AudioMode = "record" | "upload";
type PipelineStage = "idle" | "transcribing" | "saving";

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** 128 kbps opus: near-transparent for speech. 20-min segments keep
 *  each file ~19 MB, under Groq's 25 MB transcription cap. */
const RECORDING_BITRATE = 128000;
const SEGMENT_SECONDS = 20 * 60;

/** Raw room audio. Browser defaults (echoCancellation/noiseSuppression/
 *  autoGainControl ON) are tuned for 1:1 calls and gate out everyone
 *  except the nearest speaker in a meeting room. */
const RAW_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: true,
  sampleRate: 48000,
  channelCount: 1,
};

function pickSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

function getDefaultDateInput(queryDate?: string | null): string {
  if (queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate)) {
    return queryDate;
  }
  if (typeof window === "undefined") return "";
  return toLocalDateKey(new Date());
}

function getDefaultTimeInput(): string {
  if (typeof window === "undefined") return "09:00";
  return toLocalTimeInput(new Date());
}

function combineDateAndTimeIso(dateStr: string, timeStr: string): string {
  if (!dateStr) return new Date().toISOString();
  const safeTime = timeStr && /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : "09:00";
  const local = new Date(`${dateStr}T${safeTime}:00`);
  if (Number.isNaN(local.getTime())) {
    return new Date().toISOString();
  }
  return local.toISOString();
}

/* --- Recording recovery: segments persist in IndexedDB so a refresh,
   tab crash or OS kill does not lose the whole meeting. --- */
function idbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("relay-recordings", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("segments");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbSaveSegments(files: File[], elapsed: number) {
  try {
    const db = await idbOpen();
    const tx = db.transaction("segments", "readwrite");
    tx.objectStore("segments").put({ files, elapsed, savedAt: Date.now() }, "current");
  } catch { /* recovery is best-effort */ }
}
async function idbLoadSegments(): Promise<{ files: File[]; elapsed: number } | null> {
  try {
    const db = await idbOpen();
    return await new Promise((resolve) => {
      const req = db.transaction("segments").objectStore("segments").get("current");
      req.onsuccess = () => resolve(req.result?.files?.length ? req.result : null);
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}
async function idbClearSegments() {
  try {
    const db = await idbOpen();
    db.transaction("segments", "readwrite").objectStore("segments").delete("current");
  } catch { /* ignore */ }
}

function buildFallbackTitle(): string {
  const now = new Date();
  return `Meeting — ${now.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })}, ${now.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

export function NewMeetingClient() {
  const searchParams = useSearchParams();
  const isRecordReady = searchParams.get("mode") === "record";
  const shouldAutoStart =
    isRecordReady && searchParams.get("autostart") === "1";
  const queryDate = searchParams.get("date");
  const attachMeetingId = searchParams.get("meetingId");
  const [attachedMeeting, setAttachedMeeting] = useState<Meeting | null>(null);

  // Meeting metadata
  const [title, setTitle] = useState("");
  const [dateStr, setDateStr] = useState(() => getDefaultDateInput(queryDate));
  const [timeStr, setTimeStr] = useState(getDefaultTimeInput);
  const [durationMinutes, setDurationMinutes] = useState<number>(
    DEFAULT_MEETING_DURATION_MINUTES
  );
  const [customDurationTouched, setCustomDurationTouched] = useState(false);
  const [agenda, setAgenda] = useState("");
  const [meetLink, setMeetLink] = useState("");
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [attendeeName, setAttendeeName] = useState("");
  const [attendeeEmail, setAttendeeEmail] = useState("");
  const [attendeeRole, setAttendeeRole] = useState("");

  // Audio capture state
  const [audioMode, setAudioMode] = useState<AudioMode>("record");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [recordingState, setRecordingState] = useState<
    "idle" | "recording" | "paused"
  >("idle");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [recordedDurationMinutes, setRecordedDurationMinutes] = useState<
    number | undefined
  >(undefined);
  const [dragOver, setDragOver] = useState(false);

  // Transcript & saved pending meeting state
  const [transcript, setTranscript] = useState("");
  const [cleanedTranscript, setCleanedTranscript] = useState("");
  const [audioSegments, setAudioSegments] = useState<File[]>([]);
  const [inputLevel, setInputLevel] = useState(0);
  const [micTestState, setMicTestState] = useState<"idle" | "testing" | "good" | "quiet">("idle");
  const [savedMeeting, setSavedMeeting] = useState<Meeting | null>(null);
  const [recovered, setRecovered] = useState<{ files: File[]; elapsed: number } | null>(null);
  useEffect(() => { void idbLoadSegments().then((r) => { if (r) setRecovered(r); }); }, []);

  // Status
  const [stage, setStage] = useState<PipelineStage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedSecondsRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recordButtonRef = useRef<HTMLButtonElement | null>(null);
  const autoStartAttemptedRef = useRef(false);
  const segmentsRef = useRef<File[]>([]);
  const segmentStartElapsedRef = useRef(0);
  const rotatingRef = useRef(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const analyserCleanupRef = useRef<(() => void) | null>(null);

  const isBusy = stage !== "idle";

  useEffect(() => {
    if (!attachMeetingId) return;
    fetch(`/api/meetings/${attachMeetingId}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { meeting?: Meeting } | null) => {
        if (!d?.meeting) return;
        setAttachedMeeting(d.meeting);
        setTitle(d.meeting.title);
        setAgenda(d.meeting.agenda ?? "");
        setMeetLink(d.meeting.meetLink ?? "");
        setAttendees(d.meeting.attendees ?? []);
        setNotice(`Recording will attach to "${d.meeting.title}" — no duplicate meeting will be created.`);
      })
      .catch(() => setError("Could not load the meeting to attach this recording to."));
  }, [attachMeetingId]);

  useEffect(() => {
    if (isRecordReady) {
      recordButtonRef.current?.focus({ preventScroll: true });
    }
    if (shouldAutoStart && !autoStartAttemptedRef.current) {
      autoStartAttemptedRef.current = true;
      const timer = setTimeout(() => {
        if (recordingState === "idle" && !isBusy) {
          recordButtonRef.current?.click();
        }
      }, 60);
      return () => clearTimeout(timer);
    }
    if (!shouldAutoStart) {
      autoStartAttemptedRef.current = false;
    }
  }, [isRecordReady, shouldAutoStart, recordingState, isBusy]);

  // Cleanup ONLY on unmount. (Previously depended on audioUrl, so
  // attaching a file mid-recording stopped the mic tracks while the
  // UI kept showing "Recording".)
  const audioUrlRef = useRef<string | null>(null);
  useEffect(() => { audioUrlRef.current = audioUrl; }, [audioUrl]);
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      analyserCleanupRef.current?.();
      wakeLockRef.current?.release().catch(() => {});
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);

  // Warn before losing an in-memory recording / unsaved transcript.
  useEffect(() => {
    if (recordingState === "idle" && !transcript.trim()) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [recordingState, transcript]);

  const canSaveDraft = useMemo(() => {
    return transcript.trim().length > 0;
  }, [transcript]);

  function attachAudioFile(file: File, durationSec?: number, fromRecording = false) {
    if (!fromRecording) {
      const okType = file.type.startsWith("audio/") || /\.(mp3|wav|m4a|webm|ogg|mp4|aac|flac)$/i.test(file.name);
      if (!okType) { setError(`"${file.name}" is not an audio file. Upload MP3, WAV, M4A, WebM, OGG or MP4.`); return; }
      if (file.size > 24 * 1024 * 1024) { setError(`"${file.name}" is ${(file.size/1048576).toFixed(1)} MB, over the 24 MB transcription limit. Split it into parts under 24 MB, or record in the app (it auto-splits).`); return; }
      if (file.size === 0) { setError("That file is empty."); return; }
      // New source: never reuse a previous transcript/segments.
      setTranscript(""); setCleanedTranscript("");
      setAudioSegments([]); segmentsRef.current = [];
    }
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    const nextUrl = URL.createObjectURL(file);
    setAudioFile(file);
    setAudioUrl(nextUrl);
    if (typeof durationSec === "number" && durationSec > 0) {
      const mins = Math.max(1, Math.round(durationSec / 60));
      setRecordedDurationMinutes(mins);
      if (!customDurationTouched) {
        setDurationMinutes(mins);
      }
    } else {
      setRecordedDurationMinutes(undefined);
    }
    setError(null);
  }

  function clearAudio() {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioFile(null);
    setAudioUrl(null);
    setAudioSegments([]);
    segmentsRef.current = [];
    setTranscript("");
    setCleanedTranscript("");
    setElapsedSeconds(0);
    setRecordedDurationMinutes(undefined);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function resetFormForNewMeeting() {
    clearAudio();
    setAttachedMeeting(null);
    setMeetLink("");
    setAudioMode("record");
    setMicTestState("idle");
    elapsedSecondsRef.current = 0;
    if (attachMeetingId) window.history.replaceState(null, "", "/meetings/new?mode=record");
    setTitle("");
    setDateStr(getDefaultDateInput(queryDate));
    setTimeStr(getDefaultTimeInput());
    setDurationMinutes(DEFAULT_MEETING_DURATION_MINUTES);
    setCustomDurationTouched(false);
    setAgenda("");
    setAttendees([]);
    setAttendeeName("");
    setAttendeeEmail("");
    setAttendeeRole("");
    setTranscript("");
    setCleanedTranscript("");
    setSavedMeeting(null);
    setError(null);
    setNotice(null);
    setStage("idle");
  }

  function startLevelMeter(stream: MediaStream) {
    try {
      const ctx = new AudioContext();
      void ctx.resume().catch(() => {});
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let raf = 0;
      let peak = 0;
      let lastUi = 0;
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) { const d = (v - 128) / 128; sum += d * d; }
        const rms = Math.sqrt(sum / data.length);
        peak = Math.max(peak, rms);
        const now = performance.now();
        if (now - lastUi > 100) { lastUi = now; setInputLevel(Math.min(1, rms * 4)); }
        raf = requestAnimationFrame(tick);
      };
      tick();
      analyserCleanupRef.current = () => {
        cancelAnimationFrame(raf);
        ctx.close().catch(() => {});
        setInputLevel(0);
      };
      return () => peak;
    } catch {
      return () => 0;
    }
  }

  async function testMicrophone() {
    setError(null);
    setMicTestState("testing");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: RAW_AUDIO_CONSTRAINTS,
      });
      const getPeak = startLevelMeter(stream);
      setNotice("Mic test: speak at normal volume from where you will sit...");
      await new Promise((r) => setTimeout(r, 3000));
      const peak = getPeak();
      analyserCleanupRef.current?.();
      analyserCleanupRef.current = null;
      stream.getTracks().forEach((t) => t.stop());
      setMicTestState(peak > 0.02 ? "good" : "quiet");
      setNotice(
        peak > 0.02
          ? "Mic level is good. Room mode is ready."
          : "Mic level is very quiet. Move the phone to the centre of the table and test again."
      );
    } catch {
      setMicTestState("idle");
      setError("Microphone access was denied or unavailable for the test.");
    }
  }

  function startSegment(stream: MediaStream, mimeType: string | undefined) {
    chunksRef.current = [];
    segmentStartElapsedRef.current = elapsedSecondsRef.current;
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: RECORDING_BITRATE })
      : new MediaRecorder(stream, { audioBitsPerSecond: RECORDING_BITRATE });
    mediaRecorderRef.current = recorder;
    recorder.onerror = () => {
      setError("Recording hit an error (mic interrupted?). What was captured so far is being saved below.");
      if (recorder.state !== "inactive") recorder.stop();
    };
    stream.getAudioTracks().forEach((track) => {
      track.onended = () => {
        if (mediaRecorderRef.current?.state !== "inactive") {
          setError("Microphone disconnected mid-recording. Saving what was captured so far.");
          mediaRecorderRef.current?.stop();
        }
      };
    });
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      const finalMime = recorder.mimeType || mimeType || "audio/webm";
      const ext = finalMime.includes("mp4") ? "m4a" : finalMime.includes("ogg") ? "ogg" : "webm";
      const blob = new Blob(chunksRef.current, { type: finalMime });
      const part = segmentsRef.current.length + 1;
      segmentsRef.current = [
        ...segmentsRef.current,
        new File([blob], `meeting-recording-part-${part}.${ext}`, { type: finalMime }),
      ];
      void idbSaveSegments(segmentsRef.current, elapsedSecondsRef.current);
      if (rotatingRef.current) {
        rotatingRef.current = false;
        startSegment(stream, mimeType);
        return;
      }
      const segments = segmentsRef.current;
      setAudioSegments(segments);
      attachAudioFile(segments[0], elapsedSecondsRef.current, true);
      if (segments.length > 1) {
        setNotice(
          `Recorded in ${segments.length} parts for transcription quality. All parts transcribe together.`
        );
      }
      analyserCleanupRef.current?.();
      analyserCleanupRef.current = null;
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
      stream.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      setRecordingState("idle");
    };
    recorder.start(1000);
  }

  async function startRecording() {
    setError(null);
    setNotice(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError("Audio recording is not supported in this browser. Switch to the Upload File tab instead.");
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: RAW_AUDIO_CONSTRAINTS });
      } catch (firstErr) {
        // Only retry on constraint rejection. Permission denied / no
        // device / mic busy must surface immediately, not re-prompt.
        if ((firstErr as { name?: string })?.name !== "OverconstrainedError") throw firstErr;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
        });
      }
      mediaStreamRef.current = stream;
      segmentsRef.current = [];
      setAudioSegments([]);
      setTranscript("");
      setCleanedTranscript("");
      setSavedMeeting(null);
      elapsedSecondsRef.current = 0;
      setElapsedSeconds(0);
      startLevelMeter(stream);
      // Keep the screen awake so the phone does not sleep mid-meeting.
      try {
        wakeLockRef.current = await (
          navigator as Navigator & {
            wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> };
          }
        ).wakeLock?.request("screen") ?? null;
      } catch { wakeLockRef.current = null; }
      startSegment(stream, pickSupportedMimeType());
      setRecordingState("recording");
      startTickTimer();
    } catch (err) {
      const name = (err as { name?: string })?.name;
      const message =
        name === "NotAllowedError" ? "Microphone permission was denied. Allow microphone access for this site in your browser settings, then tap Start Recording again."
        : name === "NotFoundError" ? "No microphone found on this device."
        : name === "NotReadableError" ? "The microphone is busy in another app (Meet/Zoom call?). End that call or close the other app, then try again."
        : err instanceof Error ? err.message : "Microphone access was denied or unavailable.";
      setError(`Could not start recording: ${message}`);
      setRecordingState("idle");
    }
  }

  function startTickTimer() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      elapsedSecondsRef.current += 1;
      setElapsedSeconds(elapsedSecondsRef.current);
      const segmentBytes = chunksRef.current.reduce((n, c) => n + c.size, 0);
      if (
        (elapsedSecondsRef.current - segmentStartElapsedRef.current >= SEGMENT_SECONDS ||
          segmentBytes >= 18 * 1024 * 1024) &&
        mediaRecorderRef.current?.state === "recording"
      ) {
        rotatingRef.current = true;
        mediaRecorderRef.current.stop();
      }
    }, 1000);
  }

  function pauseOrResumeRecording() {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (recorder.state === "recording") {
      recorder.pause();
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      setRecordingState("paused");
    } else if (recorder.state === "paused") {
      recorder.resume();
      startTickTimer();
      setRecordingState("recording");
    }
  }

  function stopRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }

  function handleAddAttendee() {
    const name = attendeeName.trim();
    if (!name) return;
    setAttendees((prev) => [
      ...prev,
      {
        name,
        email: attendeeEmail.trim() || undefined,
        role: attendeeRole.trim() || undefined,
      },
    ]);
    setAttendeeName("");
    setAttendeeEmail("");
    setAttendeeRole("");
  }

  function removeAttendee(index: number) {
    setAttendees((prev) => prev.filter((_, i) => i !== index));
  }

  async function transcribeOne(file: File, prompt: string) {
    let res: Response | null = null;
    // Vercel functions reject request bodies over ~4.5 MB, so large
    // recordings upload straight from the browser to private Blob
    // storage first, then the server transcribes from there.
    if (file.size > 4_000_000) {
      try {
        const { upload } = await import("@vercel/blob/client");
        const blob = await upload(file.name, file, {
          access: "private",
          handleUploadUrl: "/api/blob-upload",
        });
        res = await fetch("/api/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ blobUrl: blob.url, fileName: file.name, prompt }),
          signal: AbortSignal.timeout(180_000),
        });
      } catch (blobErr) {
        // Never fall back to direct upload for large files: the
        // platform rejects >4.5 MB bodies with an HTML error page.
        throw new Error(
          `Upload failed for ${file.name} (${(file.size/1048576).toFixed(1)} MB). Check your connection and tap Transcribe again. ${blobErr instanceof Error ? blobErr.message : ""}`.trim()
        );
      }
    }
    if (!res) {
      const form = new FormData();
      form.append("file", file);
      form.append("prompt", prompt);
      res = await fetch("/api/transcribe", { method: "POST", body: form, signal: AbortSignal.timeout(180_000) });
    }
    const raw = await res.text();
    let data: { transcript?: string; cleanedTranscript?: string; duration?: number | null; error?: string } = {};
    try { data = JSON.parse(raw); } catch { /* HTML error page */ }
    if (!res.ok) throw new Error(data.error || `Transcription failed (${res.status}). Tap Transcribe to retry.`);
    return data;
  }

  async function runTranscribe(file: File): Promise<{ text: string; cleaned: string; durationMinutes?: number }> {
    setStage("transcribing");
    const names = attendees.map((a) => a.name).join(", ");
    const prompt = [
      title.trim() ? `Meeting: ${title.trim()}.` : "Business meeting.",
      names ? `Speakers may include ${names}.` : "",
      "English mixed with Hindi (Hinglish), transcribe exactly as spoken, Hindi words in Roman script, numbers verbatim.",
      "Terms: GSTIN, EMD, auction, KPI, MOM, lakh, crore.",
    ].filter(Boolean).join(" ");
    const parts = audioSegments.length > 1 ? audioSegments : [file];
    const rawParts: string[] = [];
    const cleanedParts: string[] = [];
    let totalDuration = 0;
    for (let i = 0; i < parts.length; i++) {
      if (parts.length > 1) setNotice(`Transcribing part ${i + 1} of ${parts.length}...`);
      let data: Awaited<ReturnType<typeof transcribeOne>> | null = null;
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3 && !data; attempt++) {
        try { data = await transcribeOne(parts[i], prompt); }
        catch (e) { lastErr = e; if (attempt < 2) await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); }
      }
      if (!data) {
        // Keep completed parts visible instead of discarding them.
        if (rawParts.length) { setTranscript(rawParts.join("\n\n")); setCleanedTranscript(cleanedParts.join("\n\n")); }
        throw new Error(`Part ${i + 1} of ${parts.length} failed after retries: ${lastErr instanceof Error ? lastErr.message : "unknown error"}. Completed parts are kept below; tap Transcribe to retry.`);
      }
      if (data.transcript?.trim()) rawParts.push(data.transcript.trim());
      if (data.cleanedTranscript?.trim()) cleanedParts.push(parts.length > 1 ? `--- Part ${i + 1} ---\n${data.cleanedTranscript.trim()}` : data.cleanedTranscript.trim());
      if (typeof data.duration === "number") totalDuration += data.duration;
    }
    const text = rawParts.join("\n\n");
    if (!text) throw new Error("Transcription returned an empty transcript. Was anyone speaking near the mic? Check the recording preview and try again.");
    const durationMinutes = totalDuration > 0 ? Math.max(1, Math.round(totalDuration / 60)) : undefined;
    if (durationMinutes) setRecordedDurationMinutes(durationMinutes);
    const cleaned = cleanedParts.join("\n\n");
    setTranscript(text);
    setCleanedTranscript(cleaned);
    return { text, cleaned, durationMinutes };
  }

  async function persistMeeting(
    transcriptText: string,
    status: "pending_summary" | "draft" | "scheduled",
    explicit?: { cleaned?: string; durationMinutes?: number }
  ): Promise<Meeting> {
    const cleanedToSave = explicit?.cleaned ?? cleanedTranscript;
    const durationToSave = explicit?.durationMinutes ?? recordedDurationMinutes;
    setStage("saving");
    if (attachMeetingId) {
      const prior = attachedMeeting?.transcript?.trim();
      // Scheduling/editing must NEVER wipe an existing transcript.
      const merged = !transcriptText.trim()
        ? (prior ?? "")
        : prior && !prior.includes(transcriptText.trim())
          ? `${prior}\n\n--- Additional recording ---\n${transcriptText.trim()}`
          : transcriptText;
      const res = await fetch(`/api/meetings/${attachMeetingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || attachedMeeting?.title,
          agenda: agenda.trim() || undefined,
          meetLink: meetLink.trim() || undefined,
          attendees,
          transcript: merged,
          cleanedTranscript: cleanedToSave || attachedMeeting?.cleanedTranscript || undefined,
          status: status === "scheduled" && attachedMeeting && attachedMeeting.status !== "scheduled" ? attachedMeeting.status : status,
          ...(durationToSave ? { durationMinutes: durationToSave } : {}),
        }),
      });
      const data = (await res.json()) as { meeting?: Meeting; error?: string };
      if (!res.ok || !data.meeting) throw new Error(data.error || "Failed to attach recording to meeting.");
      return data.meeting;
    }
    const resolvedTitle = title.trim() || buildFallbackTitle();
    const startsAt = combineDateAndTimeIso(dateStr, timeStr);
    const resolvedDuration =
      durationToSave && !customDurationTouched
        ? durationToSave
        : Math.max(5, Number(durationMinutes) || DEFAULT_MEETING_DURATION_MINUTES);
    const endsAt = new Date(
      new Date(startsAt).getTime() + resolvedDuration * 60_000
    ).toISOString();

    const res = await fetch("/api/meetings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: resolvedTitle,
        date: startsAt,
        startsAt,
        endsAt,
        durationMinutes: resolvedDuration,
        agenda: agenda.trim() || undefined,
        meetLink: meetLink.trim() || undefined,
        status,
        attendees,
        transcript: transcriptText,
        cleanedTranscript: cleanedToSave || undefined,
        summary: "",
        decisions: [],
        actionItems: [],
        followUpEmail: {
          subject: `Follow-up: ${resolvedTitle}`,
          body: "",
        },
        emailTimeline: [],
      }),
    });

    const data = (await res.json()) as {
      meeting?: Meeting;
      error?: string;
    };
    if (!res.ok || !data.meeting) {
      throw new Error(data.error || "Failed to save meeting.");
    }

    return data.meeting;
  }

  async function handleScheduleMeeting() {
    if (!title.trim()) {
      setError("Enter a meeting title to schedule it on the calendar.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const meeting = await persistMeeting("", "scheduled");
      setSavedMeeting(meeting);
      setNotice("Meeting scheduled on calendar.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to schedule meeting."
      );
    } finally {
      setStage("idle");
    }
  }

  async function handleTranscribeOnly() {
    if (!audioFile) {
      setError("Record or upload an audio file first.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await runTranscribe(audioFile);
      setNotice(
        "Transcribed. Review below, then save."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transcription error.");
    } finally {
      setStage("idle");
    }
  }

  async function handleTranscribeAndQueue() {
    if (!audioFile && !transcript.trim()) {
      setError("Record or upload audio, or paste a transcript to continue.");
      return;
    }

    setError(null);
    setNotice(null);

    try {
      let currentTranscript = transcript.trim();
      let explicit: { cleaned?: string; durationMinutes?: number } | undefined;
      if (audioFile && !currentTranscript) {
        const r = await runTranscribe(audioFile);
        currentTranscript = r.text;
        explicit = { cleaned: r.cleaned, durationMinutes: r.durationMinutes };
      }

      const meeting = await persistMeeting(currentTranscript, "pending_summary", explicit);
      void idbClearSegments();
      setSavedMeeting(meeting);
      setStage("idle");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save meeting."
      );
      setStage("idle");
    }
  }

  async function handleSaveAsDraft() {
    if (!transcript.trim()) {
      setError("Provide or transcribe a transcript first.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const meeting = await persistMeeting(transcript.trim(), "draft");
      setSavedMeeting(meeting);
      setNotice("Meeting saved as draft.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save draft.");
    } finally {
      setStage("idle");
    }
  }

  if (savedMeeting) {
    const isPending = savedMeeting.status === "pending_summary";
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <section className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[var(--shadow-xs)] sm:p-8">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                isPending
                  ? "bg-[var(--violet-soft)] text-[var(--violet)] ring-1 ring-[#d9d6fe]"
                  : "bg-[var(--green-soft)] text-[var(--green)] ring-1 ring-[#a6f4c5]"
              }`}
            >
              {isPending ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <CheckCircle2 className="h-6 w-6" />
              )}
            </div>
            <div className="min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  isPending
                    ? "bg-[var(--violet-soft)] text-[var(--violet)] ring-1 ring-[#d9d6fe]"
                    : "bg-[#f2f4f7] text-[var(--text-2)] ring-1 ring-slate-500/20"
                }`}
              >
                <Clock className="h-3 w-3" />
                {isPending ? "Pending Summary" : "Draft Saved"}
              </span>
              <h2 className="mt-2 break-words text-lg font-semibold text-[var(--foreground)] sm:text-xl">
                {isPending
                  ? "Summary is being prepared automatically"
                  : "Meeting saved as draft"}
              </h2>
              <p className="mt-1 text-sm text-[var(--text-2)]">
                {isPending
                  ? "Your transcript has been saved. The Antigravity worker will generate the executive summary, decisions, action items, and follow-up email automatically."
                  : "Your transcript was saved as a draft. You can review or queue it for summarization anytime from the meeting detail page."}
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-3)]">
              Saved Meeting
            </p>
            <p className="mt-1 break-words text-sm font-semibold text-[var(--foreground)]">
              {savedMeeting.title}
            </p>
            {savedMeeting.transcript && (
              <p className="mt-2 line-clamp-4 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[var(--text-2)]">
                {savedMeeting.transcript}
              </p>
            )}
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Link
              href={`/meetings/${savedMeeting.id}`}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--foreground)] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1d2939]"
            >
              <span>Open Meeting Brief</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={resetFormForNewMeeting}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-white px-5 py-3 text-sm font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)]"
            >
              <Mic className="h-4 w-4 text-[var(--red)]" />
              <span>Record Another</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#fecdca] bg-[var(--red-soft)] px-4 py-3 text-sm text-[var(--red)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#a6f4c5] bg-[var(--green-soft)] px-4 py-3 text-sm text-[var(--green)]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{notice}</span>
        </div>
      )}

      {recovered && recordingState === "idle" && !audioFile && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
          <span>Recovered an unsaved recording ({recovered.files.length} part{recovered.files.length > 1 ? "s" : ""}, {formatTimer(recovered.elapsed)}) from before a refresh or crash.</span>
          <span className="flex gap-2">
            <button type="button" className="min-h-[44px] rounded-lg bg-[var(--foreground)] px-4 py-2 text-xs font-semibold text-white" onClick={() => {
              segmentsRef.current = recovered.files;
              setAudioSegments(recovered.files);
              elapsedSecondsRef.current = recovered.elapsed;
              setElapsedSeconds(recovered.elapsed);
              attachAudioFile(recovered.files[0], recovered.elapsed, true);
              setRecovered(null);
              setNotice("Recovered recording loaded. Tap Transcribe Audio.");
            }}>Restore recording</button>
            <button type="button" className="min-h-[44px] rounded-lg border border-amber-300 bg-white px-4 py-2 text-xs font-medium" onClick={() => { void idbClearSegments(); setRecovered(null); }}>Discard</button>
          </span>
        </div>
      )}

      {isBusy && (
        <div className="flex items-center gap-3 rounded-xl border border-sky-200 bg-[var(--blue-soft)] px-4 py-3 text-sm font-medium text-sky-900">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--blue)]" />
          <span>
            {stage === "transcribing" &&
              "Transcribing your recording..."}
            {stage === "saving" &&
              "Saving meeting & queuing for automatic summary..."}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6">
        {/* Left Column: Audio Capture + Details + Transcript */}
        <div className="flex min-w-0 flex-col gap-5 sm:gap-6 lg:col-span-7">
          {/* Audio Capture Card — brought to top on mobile when ?mode=record */}
          <section
            className={`rounded-xl border bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5 ${
              isRecordReady
                ? "order-first border-[#fecdca] ring-2 ring-[rgba(217,45,32,0.12)] lg:order-none"
                : "border-[var(--border)]"
            }`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[var(--foreground)]">
                  Record or upload
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-3)]">
                  Record from your microphone, or upload an audio file.
                </p>
              </div>

              <div className="grid grid-cols-2 rounded-lg bg-[#f2f4f7] p-1 sm:inline-flex">
                <button
                  type="button"
                  onClick={() => setAudioMode("record")} disabled={recordingState !== "idle"}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                    audioMode === "record"
                      ? "bg-white text-[var(--foreground)] shadow-[var(--shadow-xs)]"
                      : "text-[var(--text-2)] hover:text-[var(--foreground)]"
                  }`}
                >
                  <Mic className="h-4 w-4" />
                  Record
                </button>
                <button
                  type="button"
                  onClick={() => setAudioMode("upload")} disabled={recordingState !== "idle"}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                    audioMode === "upload"
                      ? "bg-white text-[var(--foreground)] shadow-[var(--shadow-xs)]"
                      : "text-[var(--text-2)] hover:text-[var(--foreground)]"
                  }`}
                >
                  <Upload className="h-4 w-4" />
                  Upload File
                </button>
              </div>
            </div>

            {audioMode === "record" ? (
              <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-5">
                <div className="flex flex-col items-center justify-center text-center">
                  <div className="flex items-center gap-2 font-mono text-3xl font-semibold text-[var(--foreground)]">
                    {recordingState === "recording" && (
                      <span className="h-3 w-3 animate-pulse rounded-full bg-[var(--red)]" />
                    )}
                    {recordingState === "paused" && (
                      <span className="h-3 w-3 rounded-full bg-[#f79009]" />
                    )}
                    <span>{formatTimer(elapsedSeconds)}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-3)]">
                    {recordingState === "idle" &&
                      "Ready when you are"}
                    {recordingState === "recording" && "Recording in progress..."}
                    {recordingState === "paused" && "Recording paused"}
                  </p>
                  {/* Live input level: proves the room is being heard */}
                  <div className="mt-3 w-full max-w-xs" aria-label="Microphone input level">
                    <div className="h-2 overflow-hidden rounded-full bg-[#eaecf0]">
                      <div
                        className={`h-full rounded-full transition-[width] duration-75 ${inputLevel > 0.85 ? "bg-[var(--red)]" : "bg-[var(--accent)]"}`}
                        style={{ width: `${Math.round(inputLevel * 100)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-3)]">
                      {recordingState === "recording"
                        ? inputLevel > 0.03
                          ? "Hearing the room"
                          : "Very quiet — move the phone closer to the speakers"
                        : "Room mode · raw audio · 128 kbps"}
                    </p>
                  </div>
                  <p className="mt-2 max-w-sm text-[11px] leading-relaxed text-[var(--text-3)]">
                    Phone in the centre of the table, screen up, nothing covering
                    the mic. Long meetings auto-split into 20-minute parts.
                  </p>

                  <div className="mt-4 flex w-full flex-col items-stretch justify-center gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                    {recordingState === "idle" ? (
                      <>
                      <button
                        ref={recordButtonRef}
                        type="button"
                        onClick={startRecording}
                        disabled={isBusy}
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[var(--red)] px-6 py-3 text-sm font-semibold text-white shadow-[var(--shadow-xs)] transition-colors hover:bg-[#b42318] disabled:opacity-50"
                      >
                        <Mic className="h-5 w-5" />
                        {audioFile ? "Record Again" : "Start Recording"}
                      </button>
                      <button
                        type="button"
                        onClick={testMicrophone}
                        disabled={isBusy || micTestState === "testing"}
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-white px-5 py-3 text-sm font-medium text-[var(--text-2)] hover:bg-[#f2f4f7] disabled:opacity-50"
                      >
                        {micTestState === "testing" ? "Listening…" : micTestState === "good" ? "Mic ✓ Test Again" : "Test Mic"}
                      </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={pauseOrResumeRecording}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-4 py-2.5 text-sm font-medium text-[var(--text-2)] hover:bg-[#f2f4f7]"
                        >
                          {recordingState === "recording" ? (
                            <>
                              <Pause className="h-4 w-4" />
                              Pause
                            </>
                          ) : (
                            <>
                              <Play className="h-4 w-4" />
                              Resume
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[var(--foreground)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1d2939]"
                        >
                          <Square className="h-4 w-4" />
                          Stop Recording
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) attachAudioFile(dropped);
                }}
                className={`mt-4 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                  dragOver
                    ? "border-teal-500 bg-[var(--accent-soft)]/50"
                    : "border-[var(--border)] bg-[var(--surface-2)] hover:border-[var(--border-strong)]"
                }`}
              >
                <FileAudio className="h-8 w-8 text-[var(--text-3)]" />
                <p className="mt-2 text-sm font-medium text-[var(--text-2)]">
                  Drag and drop an audio file here
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-3)]">
                  MP3, WAV, M4A, WebM, OGG or MP4
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.webm,.ogg,.mp4,.aac"
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    if (selected) attachAudioFile(selected);
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isBusy}
                  className="mt-3 min-h-[44px] rounded-lg border border-[var(--border-strong)] bg-white px-4 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#f2f4f7]"
                >
                  Choose Audio File
                </button>
              </div>
            )}

            {/* Attached Audio Preview */}
            {audioFile && audioUrl && (
              <div className="mt-4 rounded-2xl border border-[var(--border)] bg-white p-3.5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FileAudio className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[var(--foreground)]">
                        {audioFile.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-3)]">
                        {formatBytes(audioFile.size)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTranscribeOnly}
                      disabled={isBusy}
                      className="min-h-[44px] flex-1 rounded-full bg-[var(--foreground)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1d2939] disabled:opacity-50 sm:flex-none"
                    >
                      Transcribe Audio
                    </button>
                    <button
                      type="button"
                      onClick={clearAudio}
                      disabled={isBusy || recordingState !== "idle"}
                      aria-label="Remove audio"
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[#f2f4f7] hover:text-[var(--red)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <audio controls src={audioUrl} className="mt-3 w-full" />
              </div>
            )}
          </section>

          {/* Meeting Info Card */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Meeting Details
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              Add a title, timestamp, and participants for contact tracking.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-6">
              <div className="min-w-0 sm:col-span-6">
                <label
                  htmlFor="meeting-title"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-2)]"
                >
                  Meeting Title
                </label>
                <input
                  id="meeting-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Q1 Enterprise Pilot & Onboarding Sync"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[rgba(14,147,132,0.18)] sm:text-sm"
                />
              </div>

              <div className="min-w-0 sm:col-span-2">
                <label
                  htmlFor="meeting-date"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-2)]"
                >
                  Date
                </label>
                <input
                  id="meeting-date"
                  type="date"
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[rgba(14,147,132,0.18)] sm:text-sm"
                />
              </div>

              <div className="min-w-0 sm:col-span-2">
                <label
                  htmlFor="meeting-time"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-2)]"
                >
                  Start Time
                </label>
                <input
                  id="meeting-time"
                  type="time"
                  value={timeStr}
                  onChange={(e) => setTimeStr(e.target.value)}
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[rgba(14,147,132,0.18)] sm:text-sm"
                />
              </div>

              <div className="min-w-0 sm:col-span-2">
                <label
                  htmlFor="meeting-duration"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-2)]"
                >
                  Duration (min)
                </label>
                <select
                  id="meeting-duration"
                  value={durationMinutes}
                  onChange={(e) => {
                    setDurationMinutes(Number(e.target.value));
                    setCustomDurationTouched(true);
                  }}
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[rgba(14,147,132,0.18)] sm:text-sm"
                >
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                  <option value={45}>45 min</option>
                  <option value={60}>60 min</option>
                  <option value={90}>90 min</option>
                  <option value={120}>120 min</option>
                </select>
              </div>

              <div className="min-w-0 sm:col-span-6">
                <label htmlFor="meeting-meet-link" className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  Google Meet link (optional)
                </label>
                <input
                  id="meeting-meet-link"
                  type="url"
                  value={meetLink}
                  onChange={(e) => setMeetLink(e.target.value)}
                  placeholder="https://meet.google.com/abc-defg-hij"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[rgba(14,147,132,0.18)] sm:text-sm"
                />
              </div>

              <div className="min-w-0 sm:col-span-6">
                <label
                  htmlFor="meeting-agenda"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-2)]"
                >
                  Agenda (optional)
                </label>
                <textarea
                  id="meeting-agenda"
                  rows={2}
                  value={agenda}
                  onChange={(e) => setAgenda(e.target.value)}
                  placeholder="Key topics, goals, or pre-meeting notes..."
                  className="w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[rgba(14,147,132,0.18)] sm:text-sm"
                />
              </div>
            </div>

            {/* Attendees */}
            <div className="mt-5 border-t border-[var(--border)] pt-4">
              <label className="mb-2 block text-xs font-medium text-[var(--text-2)]">
                Attendees
              </label>

              {attendees.length > 0 && (
                <div className="mb-3 flex flex-wrap gap-2">
                  {attendees.map((att, idx) => (
                    <span
                      key={`${att.name}-${idx}`}
                      className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)] py-1 pl-3 pr-1 text-xs font-medium text-[var(--foreground)]"
                    >
                      <span className="truncate">{att.name}</span>
                      {att.email && (
                        <span className="hidden text-[var(--text-3)] sm:inline">
                          &lt;{att.email}&gt;
                        </span>
                      )}
                      {att.role && (
                        <span className="hidden text-[var(--text-3)] sm:inline">
                          · {att.role}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => removeAttendee(idx)}
                        aria-label={`Remove ${att.name}`}
                        className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[#eaecf0] hover:text-[var(--text-2)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  type="text"
                  value={attendeeName}
                  onChange={(e) => setAttendeeName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddAttendee();
                    }
                  }}
                  placeholder="Name (e.g. Aarav Mehta)"
                  className="min-h-[44px] rounded-xl border border-[var(--border)] px-3 py-2 text-base text-[var(--foreground)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:outline-none sm:col-span-4 sm:text-sm"
                />
                <input
                  type="email"
                  value={attendeeEmail}
                  onChange={(e) => setAttendeeEmail(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddAttendee();
                    }
                  }}
                  placeholder="Email (optional)"
                  className="min-h-[44px] rounded-xl border border-[var(--border)] px-3 py-2 text-base text-[var(--foreground)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:outline-none sm:col-span-4 sm:text-sm"
                />
                <input
                  type="text"
                  value={attendeeRole}
                  onChange={(e) => setAttendeeRole(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddAttendee();
                    }
                  }}
                  placeholder="Role (optional)"
                  className="min-h-[44px] rounded-xl border border-[var(--border)] px-3 py-2 text-base text-[var(--foreground)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:outline-none sm:col-span-3 sm:text-sm"
                />
                <button
                  type="button"
                  onClick={handleAddAttendee}
                  disabled={!attendeeName.trim()}
                  aria-label="Add attendee"
                  className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#f2f4f7] disabled:opacity-50 sm:col-span-1"
                >
                  <Plus className="h-4 w-4" />
                  <span className="sm:hidden">Add Attendee</span>
                </button>
              </div>
            </div>
          </section>

          {/* Transcript Card */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <div>
              <h2 className="text-sm font-semibold text-[var(--foreground)]">
                Transcript (English / Hinglish)
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-3)]">
                Edit before saving if anything looks off
                if needed.
              </p>
            </div>

            <textarea
              rows={7}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Transcript will appear here after audio transcription—or paste an English / Hinglish transcript directly..."
              className="mt-3 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 font-mono text-sm leading-relaxed text-[var(--foreground)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[rgba(14,147,132,0.18)] sm:text-xs"
            />
          </section>
        </div>

        {/* Right Column: Save & Queue for Antigravity Worker */}
        <div className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-5">
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Save meeting
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
Transcript, MOM, decisions and action items are generated automatically after saving.
            </p>

            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                onClick={handleTranscribeAndQueue}
                disabled={isBusy || (!audioFile && !transcript.trim())}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white shadow-[var(--shadow-xs)] transition-colors hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                <span>
                  {audioFile && !transcript.trim()
                    ? "Transcribe & Save Meeting"
                    : "Save & generate MOM"}
                </span>
              </button>

              {canSaveDraft ? (
                <button
                  type="button"
                  onClick={handleSaveAsDraft}
                  disabled={isBusy}
                  className="tap-haptic flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-white px-4 py-2.5 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  <span>Save as Draft (Skip Queue)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleScheduleMeeting}
                  disabled={isBusy || !title.trim()}
                  className="tap-haptic flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#fedf89] bg-[var(--amber-soft)] px-4 py-2.5 text-xs font-medium text-[var(--amber)] hover:bg-[var(--amber-soft)] disabled:opacity-50"
                >
                  <CalendarPlus className="h-4 w-4" />
                  <span>Schedule on Calendar (No Audio Yet)</span>
                </button>
              )}
            </div>
          </section>

          {/* Automation Info Card */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              How it works
            </h2>
            <ol className="mt-3 space-y-2.5 text-xs text-[var(--text-2)]">
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[11px] font-semibold text-white">
                  1
                </span>
                <span>
                  Your recording is transcribed, English and Hinglish.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[11px] font-semibold text-white">
                  2
                </span>
                <span>
The MOM is written for you: summary, decisions, action items with owners and dates.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[11px] font-semibold text-white">
                  3
                </span>
                <span>
A follow-up email draft is ready to review and send.
                </span>
              </li>
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
