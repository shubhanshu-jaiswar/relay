# Relay — Meeting Intelligence

**Never miss a MOM.**

Relay is a self-hosted meeting intelligence app. Record a meeting on your phone or in Google Meet, and Relay transcribes it (English and code-mixed **Hinglish** included), writes the MOM — decisions first, action items with owners and due dates, open questions — and then keeps watching: email threads linked to meetings, actions going overdue, follow-ups gone quiet, recurring reports that missed a day.

You run your own copy with your own accounts and API keys. Nothing is shared with anyone else's deployment.

![Relay dashboard](docs/dashboard-1440.png)

## Features

- **Record anywhere** — installable PWA with one-tap phone recording (room mode: raw audio, level meter, mic test), file upload, and a Chrome extension that captures Google Meet tab audio + mic. No bot joins your meeting.
- **Hinglish transcription** — Groq Whisper `large-v3` with a domain prompt (attendee names, your terms), timestamps, and a cleaned transcript alongside the untouched raw one.
- **MOMs that stay grounded** — summary, decisions, action items (owner + due date, "Not stated" when the transcript doesn't say), open questions, follow-up email draft. Numbers and names are kept verbatim.
- **Meeting ↔ email trails** — Gmail threads auto-link to meetings by participants, subject, agenda keywords and timing. Every meeting gets a full trail: agenda → pre-mails → recording → transcript → MOM → replies → action updates, with an owner on each item.
- **Meeting rating** — every completed meeting scored /100: agenda, MOM generated, MOM sent within 24h, decisions, owned/dated actions, actions closed on time, thread follow-up. Breakdown shown, no invented points.
- **Daily Final Check** — alerts for MOM not sent, overdue actions, threads gone quiet, and recurring threads (like a daily report) that missed a day.
- **Audiences** — your key people and teams as clickable cards; each shows previous, current and next week meetings only.
- **Calendar** — Google Calendar sync (primary calendar), Google-style day/week/month views, Meet links with Join & Record, sync button + auto-sync.
- **Agent control** — token-secured REST API, CLI and MCP server so your own AI agent can brief you, audit MOMs and chase actions. See `AGENT-API.md`.

![Meeting trail](docs/meeting-trail-1440.png)

## Architecture

```text
Phone PWA / Meet extension / upload
        │  audio
        ▼
Next.js app (Vercel) ── Groq Whisper ──▶ transcript
        │  pending_summary + ntfy trigger (no polling)
        ▼
Worker (any always-on machine) ── AI brain ──▶ MOM, decisions, actions
        │
        ▼
Neon Postgres + Vercel Blob        Google Calendar + Gmail (optional OAuth)
```

- **App:** Next.js (App Router, TypeScript, Tailwind), single-user login, PWA.
- **Storage:** Neon Postgres (meetings, actions, settings) + Vercel Blob (audio). Both have free tiers.
- **Transcription:** Groq Whisper (free tier is generous: 8 audio-hours/day).
- **Summarisation:** a small worker (`worker/`) woken instantly via an ntfy trigger, running an AI CLI/agent of your choice; automatic fallback to Groq/NVIDIA/OpenRouter free models if the worker is offline.
- **Extension:** `extension/` — Chrome MV3, one click inside Meet, chunked upload, MOM pipeline fires on stop.

## Quickstart

Full guide: [SETUP.md](SETUP.md). Short version:

1. Fork/clone this repo and import it into [Vercel](https://vercel.com) (free Hobby plan works).
2. In Vercel Storage, add **Neon Postgres** and a **Blob** store; connect both to the project.
3. Get a free [Groq](https://console.groq.com) API key.
4. Set environment variables (table below) in Vercel, then deploy.
5. Open your deployment, log in with `CRM_PASSWORD`, add it to your phone home screen.
6. Optional: connect Google Calendar + Gmail in Settings (your own Google Cloud OAuth client), run the worker, load the Chrome extension.

### Environment variables

| Variable | Required | What it is |
|---|---|---|
| `CRM_PASSWORD` | Yes | Your single-user login password |
| `GROQ_API_KEY` | Yes | Groq Whisper transcription (+ summary fallback) |
| `DATABASE_URL` | Yes (Vercel) | Neon Postgres, set automatically when connected |
| `BLOB_READ_WRITE_TOKEN` | Yes (Vercel) | Vercel Blob for large audio uploads |
| `WORKER_TOKEN` | For worker | Shared token between app and summary worker |
| `AGENT_TOKEN` | For agent API | Token for `/api/agent/*`, CLI and MCP |
| `TRIGGER_TOPIC` | For worker | Random, unguessable ntfy topic that wakes the worker |
| `TRIGGER_BASE_URL` | No | ntfy server, defaults to `https://ntfy.sh` |
| `NVIDIA_API_KEY` / `OPENROUTER_API_KEY` | No | Extra summary fallbacks |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | No | Calendar + Gmail trails (your own OAuth client) |
| `AGENT_ACTOR` | No | Label for your agent in the activity feed |

See `.env.example` for the annotated list. Never commit real values.

### Local development

```bash
npm install
cp .env.example .env.local   # fill in your values
npm run dev
```

## Roadmap

- Speaker diarization (who said what)
- Meet bot participant (optional, self-hosted)
- Multi-user / team workspaces
- More transcription providers

## Author

Built by **Shubhanshu Jaiswar**.

## License

[MIT](LICENSE) © Shubhanshu Jaiswar
