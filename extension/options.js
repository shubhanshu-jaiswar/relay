const urlInput = document.getElementById("crmUrl");
const tokenInput = document.getElementById("agentToken");
const msg = document.getElementById("msg");
const DEFAULT_URL = "https://your-relay.vercel.app";

chrome.storage.local.get({ crmUrl: DEFAULT_URL, agentToken: "" }).then(({ crmUrl, agentToken }) => {
  urlInput.value = crmUrl;
  tokenInput.value = agentToken;
});

document.getElementById("save").addEventListener("click", async () => {
  const crmUrl = urlInput.value.trim().replace(/\/$/, "") || DEFAULT_URL;
  const agentToken = tokenInput.value.trim();
  let parsed;
  try { parsed = new URL(crmUrl); } catch (_) { msg.textContent = "That URL is not valid."; return; }
  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
    msg.textContent = "Use an https:// Relay URL so your token is not sent in plain text."; return;
  }
  const granted = await chrome.permissions.request({ origins: [parsed.origin + "/*"] }).catch(() => false);
  if (!granted) { msg.textContent = "Permission for that site was not granted, so the extension cannot upload. Save again and allow it."; return; }
  await chrome.storage.local.set({ crmUrl, agentToken });
  msg.textContent = agentToken
    ? "Saved. Open a Google Meet tab and click the Relay icon to record."
    : "Saved URL. Add the agent token before recording.";
});

document.getElementById("test").addEventListener("click", async () => {
  const crmUrl = urlInput.value.trim().replace(/\/$/, "") || DEFAULT_URL;
  const agentToken = tokenInput.value.trim();
  msg.textContent = "Checking...";
  try {
    const res = await fetch(crmUrl + "/api/agent/health", {
      headers: agentToken ? { "x-agent-token": agentToken } : {},
    });
    msg.textContent = res.ok
      ? "Relay reachable and token accepted."
      : res.status === 401
        ? "Relay reachable, but the token was rejected. Check the token."
        : "Relay answered " + res.status + ".";
  } catch (err) {
    msg.textContent = "Could not reach Relay: " + err.message;
  }
});
