# Relay — Meet Capture extension

One click inside a Google Meet tab records everyone plus your mic and
sends it to Relay. Relay transcribes it (Groq Whisper, Hinglish aware),
creates the meeting as `pending_summary`, and the MOM pipeline writes
summary, decisions, action items and the follow-up draft. No bot joins
the call, nobody sees a participant.

## Install (2 minutes)

1. Unzip `relay-meet-extension.zip` (or use this `extension/` folder).
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the unzipped folder.
5. Click the Relay icon → **Settings**: confirm the Relay URL and paste
   your agent token (`AGENT_TOKEN`), then **Test connection**.
6. Join any Google Meet, click the Relay icon, **Start recording**.
   Talk, then **Stop and send to Relay**. The popup links straight to
   the meeting; the MOM follows within about a minute.

## How upload works

- Token-authenticated `POST /api/agent/capture` (`x-agent-token`). No
  login cookie involved, so no SameSite 401.
- Short recordings upload in one request. Long ones upload in 3 MB
  chunks (`/api/agent/capture/chunk` + `/finalize`, parts in private
  Blob storage, deleted after transcription), so the old ~18-minute
  cap is gone. Practical ceiling is the 24 MB Groq limit, roughly
  100 minutes at the 32 kbps recording rate.
- The token is stored only in `chrome.storage.local` on your machine.
  It is never in this repo or the zip.

## Honest limits

- Your mic is recorded even when you are muted in Meet. Headphones
  recommended so Meet audio does not echo into the mic.
- The Meet tab must stay open while recording; closing it ends capture.
- First run asks for microphone permission for the extension.
- Recording people: follow your meeting norms and tell participants.
