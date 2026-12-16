// Relay Meet Capture — service worker. Owns recording state, mints the
// tabCapture stream id, creates the offscreen recorder document.
let state = { recording: false, startedAt: null, tabTitle: "", status: "Idle", meetingUrl: null };
// MV3 service workers die when idle: persist state so a restart does
// not orphan a live offscreen recording.
async function persistState() { try { await chrome.storage.session.set({ relayState: state }); } catch (_) {} }
chrome.storage.session.get("relayState").then(({ relayState }) => { if (relayState) state = relayState; }).catch(() => {});

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (contexts.length > 0) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["USER_MEDIA"],
    justification: "Record Meet tab audio mixed with microphone for Relay",
  });
}

async function startRecording(tab) {
  if (state.recording) return { ok: false, error: "Already recording." };
  if (!tab || !tab.id) return { ok: false, error: "No active tab." };
  const { crmUrl, agentToken } = await chrome.storage.local.get({
    crmUrl: "https://your-relay.vercel.app",
    agentToken: "",
  });
  if (!agentToken) return { ok: false, error: "Add your Relay agent token in extension Settings first." };
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({
    target: "offscreen", type: "start", streamId, crmUrl, agentToken,
    tabTitle: tab.title || "Google Meet",
    meetLink: tab.url && tab.url.includes("meet.google.com") ? tab.url : "",
  });
  if (!res || !res.ok) return { ok: false, error: (res && res.error) || "Recorder start failed." };
  state = { recording: true, startedAt: Date.now(), tabTitle: tab.title || "Google Meet", status: "Recording", meetingUrl: null };
  await persistState();
  await chrome.action.setBadgeText({ text: "REC" });
  await chrome.action.setBadgeBackgroundColor({ color: "#d92d20" });
  return { ok: true };
}

async function stopRecording() {
  // Even if state says idle (SW restarted), ask the offscreen doc:
  // it is the source of truth for a live recorder.
  const res0 = null; void res0;
  state.status = "Uploading to Relay...";
  const res = await chrome.runtime.sendMessage({ target: "offscreen", type: "stop" });
  state.recording = false;
  state.startedAt = null;
  await persistState();
  await chrome.action.setBadgeText({ text: "" });
  if (res && res.ok) {
    state.status = "Saved to Relay. MOM is being written.";
    state.meetingUrl = res.meetingUrl || null;
  } else {
    state.status = "Failed: " + ((res && res.error) || "unknown error");
    state.meetingUrl = null;
  }
  return res || { ok: false, error: "No response from recorder." };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target === "offscreen") return;
  (async () => {
    try {
      if (msg.type === "start") {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        sendResponse(await startRecording(tab));
      } else if (msg.type === "stop") {
        sendResponse(await stopRecording());
      } else if (msg.type === "retry") {
        const res = await chrome.runtime.sendMessage({ target: "offscreen", type: "retry" });
        if (res && res.ok) { state.status = "Saved to Relay. MOM is being written."; state.meetingUrl = res.meetingUrl || null; await persistState(); }
        sendResponse(res || { ok: false, error: "No response from recorder." });
      } else if (msg.type === "state") {
        sendResponse({ ok: true, state });
      } else if (msg.type === "progress") {
        state.status = msg.status || state.status;
        await persistState();
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false, error: "Unknown message." });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    }
  })();
  return true;
});
