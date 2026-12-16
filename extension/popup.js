const btn = document.getElementById("toggle");
const statusEl = document.getElementById("status");
const timerEl = document.getElementById("timer");
const meetingLinkEl = document.getElementById("meetingLink");
let recording = false;
let startedAt = null;
let tick = null;

function fmt(ms) {
  const s = Math.floor(ms / 1000);
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

function render() {
  btn.textContent = recording ? "Stop and send to Relay" : "Start recording";
  btn.classList.toggle("stop", recording);
  timerEl.classList.toggle("rec", recording);
  clearInterval(tick);
  if (recording && startedAt) {
    const update = () => (timerEl.textContent = fmt(Date.now() - startedAt));
    update();
    tick = setInterval(update, 500);
  } else {
    timerEl.textContent = "00:00";
  }
}

async function refresh() {
  const res = await chrome.runtime.sendMessage({ type: "state" });
  if (res && res.ok) {
    recording = res.state.recording;
    startedAt = res.state.startedAt;
    statusEl.textContent = res.state.status || "";
    document.getElementById("retry").style.display = /Retry upload|kept/.test(res.state.status||"") ? "block" : "none";
    if (res.state.meetingUrl) {
      meetingLinkEl.href = res.state.meetingUrl;
      meetingLinkEl.style.display = "inline-block";
    } else {
      meetingLinkEl.style.display = "none";
    }
  }
  render();
}

btn.addEventListener("click", async () => {
  btn.disabled = true;
  statusEl.textContent = recording ? "Uploading, transcribing..." : "Starting...";
  const res = await chrome.runtime.sendMessage({ type: recording ? "stop" : "start" });
  btn.disabled = false;
  if (res && !res.ok) statusEl.textContent = "Error: " + res.error;
  await refresh();
});

document.getElementById("openCrm").addEventListener("click", async (e) => {
  e.preventDefault();
  const { crmUrl } = await chrome.storage.local.get({ crmUrl: "https://your-relay.vercel.app" });
  chrome.tabs.create({ url: crmUrl });
});
document.getElementById("openOptions").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

// Keep status fresh while uploading (popup may stay open).
setInterval(refresh, 2000);
refresh();

document.getElementById("retry").addEventListener("click", async () => {
  statusEl.textContent = "Retrying upload...";
  const res = await chrome.runtime.sendMessage({ type: "retry" });
  if (res && !res.ok) statusEl.textContent = "Error: " + res.error;
  await refresh();
});
