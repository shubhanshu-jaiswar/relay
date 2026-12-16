# Self-host your own Meeting CRM

Everyone runs their own copy with their own accounts and API keys. Nothing is shared with the original deployment.

## What you need (all free tiers)
- Vercel account (hosting)
- Groq account + API key (transcription): https://console.groq.com
- Optional: NVIDIA build.nvidia.com key and/or OpenRouter key (AI summary fallback)
- Optional: Google Cloud project with Calendar + Gmail APIs and an OAuth web client (calendar/mail trail)
- Optional: a small VM/server for the Antigravity worker (primary AI brain). Without it, summaries fall back to Groq/NVIDIA automatically.

## Deploy
1. Fork/clone this repo.
2. Import it into Vercel as a new project.
3. In Vercel Storage, add free Neon Postgres and a Blob store; connect both to the project (sets DATABASE_URL and blob vars automatically).
4. Set environment variables from `.env.example`: CRM_PASSWORD (your login), GROQ_API_KEY, WORKER_TOKEN and AGENT_TOKEN (random strings), TRIGGER_TOPIC (random unguessable name), TRIGGER_BASE_URL (default https://ntfy.sh), optional NVIDIA_API_KEY, OPENROUTER_API_KEY, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET.
5. Deploy. Open the site, log in with CRM_PASSWORD, install the PWA on your phone (Add to Home Screen).

## Google Calendar + Gmail (optional)
1. In Google Cloud Console, create a project, enable Google Calendar API and Gmail API.
2. OAuth consent screen: External, app name of your choice, add yourself as test user.
3. Create OAuth client (Web application) with redirect URI `https://<your-domain>/api/google/callback`.
4. Put client ID/secret in Vercel env, redeploy, then Settings -> Connect Google.

## Antigravity worker (optional, primary brain)
On any always-on Linux machine with the Antigravity CLI signed in:
1. Copy `worker/` and create `worker/.env` with CRM_URL, WORKER_TOKEN, TRIGGER_TOPIC, TRIGGER_BASE_URL, AGY_BIN.
2. Run `node worker/worker.mjs` under systemd (see README for a unit example).
New meetings wake the worker instantly via the ntfy trigger; no polling.

## Agent control
Your own AI agent can manage your CRM via the token-secured API in `AGENT-API.md`, the CLI in `scripts/crm.mjs`, or the MCP server in `mcp-server/`. Set AGENT_TOKEN to your own random value and keep it secret.
