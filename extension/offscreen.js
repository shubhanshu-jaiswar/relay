// Relay offscreen recorder: Meet tab audio (everyone) + mic (you), mixed.
// On stop: token-authenticated upload to POST /api/agent/capture.
// Long recordings upload in 3 MB chunks via /capture/chunk + /finalize,
// lifting the old ~18-minute direct-upload cap.
let recorder = null;
let chunks = [];
let streams = [];
let audioCtx = null;
let session = null;
let pendingBlob = null; // kept on upload failure for retry, never discarded silently

const CHUNK_BYTES = 3 * 1024 * 1024;
const DIRECT_LIMIT = 3.5 * 1024 * 1024;

async function start({ streamId, crmUrl, agentToken, tabTitle, meetLink }) {
  if (recorder) throw new Error("Already recording.");
  const tabStream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
    video: false,
  });
  let micStream;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, sampleRate: 48000 },
      video: false,
    });
  } catch (e) {
    tabStream.getTracks().forEach((t) => t.stop()); // do not leave tab silenced
    throw new Error("Microphone blocked. Allow mic access for the extension, then record again. (" + e.message + ")");
  }
  streams = [tabStream, micStream];
  audioCtx = new AudioContext();
  await audioCtx.resume();
  if (audioCtx.state !== "running") throw new Error("Audio engine did not start. Click the Relay icon again.");
  const dest = audioCtx.createMediaStreamDestination();
  const tabSrc = audioCtx.createMediaStreamSource(tabStream);
  const micSrc = audioCtx.createMediaStreamSource(micStream);
  tabSrc.connect(dest);
  micSrc.connect(dest);
  tabSrc.connect(audioCtx.destination); // tabCapture silences tab otherwise
  const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
    ? "audio/webm;codecs=opus" : "audio/webm";
  // 48 kbps opus is clear for speech and keeps a 60-min meeting
  // (~21 MB) under the 24 MB transcription cap. 64k failed at ~50 min.
  recorder = new MediaRecorder(dest.stream, { mimeType, audioBitsPerSecond: 48000 });
  chunks = [];
  recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
  recorder.start(5000);
  session = { crmUrl: crmUrl.replace(/\/$/, ""), agentToken, tabTitle, meetLink, startedAt: Date.now() };
}

function stopRecorder() {
  return new Promise((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
    recorder.stop();
  });
}

function progress(status) {
  chrome.runtime.sendMessage({ type: "progress", status }).catch(() => {});
}

async function captureFetch(path, options) {
  const res = await fetch(session.crmUrl + path, {
    ...options,
    headers: { "x-agent-token": session.agentToken, "x-agent-actor": "relay-extension", ...(options.headers || {}) },
  });
  let json = null;
  try { json = await res.json(); } catch (_) { /* non-JSON */ }
  if (!res.ok || (json && json.ok === false)) {
    throw new Error(
      res.status === 401
        ? "Relay rejected the agent token. Check Settings."
        : (json && json.error) || ("Relay capture failed (" + res.status + ").")
    );
  }
  return json && json.data ? json.data : json;
}

async function upload(blob) {
  const { tabTitle, meetLink, startedAt } = session;
  const durationMinutes = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
  const title = tabTitle.replace(/\s*-\s*Google Meet\s*$/i, "").trim() ||
    "Google Meet " + new Date(startedAt).toLocaleString();
  const meta = {
    title, meetLink: meetLink || undefined,
    startedAt: new Date(startedAt).toISOString(), durationMinutes,
  };

  if (blob.size <= DIRECT_LIMIT) {
    progress("Uploading to Relay...");
    const form = new FormData();
    form.append("file", blob, "meet-recording.webm");
    form.append("title", meta.title);
    if (meta.meetLink) form.append("meetLink", meta.meetLink);
    form.append("startedAt", meta.startedAt);
    form.append("durationMinutes", String(durationMinutes));
    const data = await captureFetch("/api/agent/capture", { method: "POST", body: form });
    return { ok: true, meetingUrl: session.crmUrl + data.meetingUrl };
  }

  const total = Math.ceil(blob.size / CHUNK_BYTES);
  const uploadId = crypto.randomUUID();
  for (let i = 0; i < total; i += 1) {
    progress("Uploading part " + (i + 1) + " of " + total + "...");
    const part = blob.slice(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
    const form = new FormData();
    form.append("file", part, "part-" + i + ".bin");
    form.append("uploadId", uploadId);
    form.append("index", String(i));
    form.append("total", String(total));
    await captureFetch("/api/agent/capture/chunk", { method: "POST", body: form });
  }
  progress("Transcribing in Relay...");
  const data = await captureFetch("/api/agent/capture/finalize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ uploadId, total, ...meta }),
  });
  return { ok: true, meetingUrl: session.crmUrl + data.meetingUrl };
}

async function stop() {
  if (!recorder) throw new Error("Not recording.");
  const blob = await stopRecorder();
  streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  if (audioCtx) await audioCtx.close();
  recorder = null; streams = []; audioCtx = null;
  try {
    const result = await upload(blob);
    session = null; chunks = []; pendingBlob = null;
    return result;
  } catch (err) {
    pendingBlob = blob; // retry via popup "Retry upload"; audio is NOT lost
    progress("Upload failed — recording kept. Open Relay icon and tap Retry upload.");
    throw new Error(err.message + " Recording kept in the extension — tap Retry upload.");
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== "offscreen") return;
  (async () => {
    try {
      if (msg.type === "start") { await start(msg); sendResponse({ ok: true }); }
      else if (msg.type === "stop") { sendResponse(await stop()); }
      else if (msg.type === "retry") {
        if (!pendingBlob || !session) throw new Error("No kept recording to retry.");
        const result = await upload(pendingBlob);
        session = null; chunks = []; pendingBlob = null;
        sendResponse(result);
      }
    } catch (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    }
  })();
  return true;
});
