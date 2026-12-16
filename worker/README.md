# Relay Meeting CRM — Antigravity Summary Worker

Standalone Node.js background worker that subscribes to an ntfy trigger stream (default `https://ntfy.sh`) for instant wakeups when a meeting enters `pending_summary` (plus a startup check and a 15-minute safety re-check), fetches pending meetings from your Meeting CRM instance, summarizes each English or code-mixed **Hinglish** transcript using the Antigravity CLI (`agy --dangerously-skip-permissions -p`), and submits the structured JSON brief back to the CRM.

Zero third-party npm dependencies are required—it uses built-in Node.js APIs (`fetch`, `node:child_process`, `node:fs`, `node:path`).

---

## Prerequisites

1. **Node.js 20+** installed on the worker VM (`node -v`).
2. **Antigravity CLI (`agy`)** installed and authenticated on the VM (`which agy`).
3. Your Meeting CRM deployed or running with `WORKER_TOKEN` configured.

---

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `CRM_URL` | Yes | — | Base URL of the Meeting CRM app (e.g. `https://your-crm.vercel.app`) |
| `WORKER_TOKEN` | Yes | — | Shared secret matching `WORKER_TOKEN` on the CRM server (sent as `x-worker-token`) |
| `TRIGGER_TOPIC` | Yes | — | Secret ntfy topic name matching `TRIGGER_TOPIC` on the CRM server (`<TRIGGER_BASE_URL>/<TRIGGER_TOPIC>/json`) |
| `TRIGGER_BASE_URL` | No | `https://ntfy.sh` | Base URL of the ntfy server (must match `TRIGGER_BASE_URL` on the CRM server) |
| `AGY_BIN` | No | `agy` | Path or binary name for the Antigravity CLI |
| `AGY_TIMEOUT_MS` | No | `300000` | Max runtime per summarization job in ms (default: 5 minutes) |

---

## Quick Run (Manual)

```bash
cd worker
CRM_URL="https://your-crm.vercel.app" \
WORKER_TOKEN="your-worker-token" \
TRIGGER_TOPIC="your-random-ntfy-topic" \
node worker.mjs
```

Or create a `worker/.env` file:

```env
CRM_URL=https://your-crm.vercel.app
WORKER_TOKEN=your-worker-token
TRIGGER_TOPIC=your-random-ntfy-topic
```

Then run:

```bash
node worker.mjs
```

---

## Installing as a systemd Service (Ubuntu / Debian VM)

1. Copy the `worker/` files to `/opt/meeting-crm-worker`:

   ```bash
   sudo mkdir -p /opt/meeting-crm-worker
   sudo cp worker/worker.mjs /opt/meeting-crm-worker/
   ```

2. Create `/opt/meeting-crm-worker/.env`:

   ```bash
   sudo tee /opt/meeting-crm-worker/.env > /dev/null <<'EOF'
   CRM_URL=https://your-crm.vercel.app
   WORKER_TOKEN=your-worker-token
   TRIGGER_TOPIC=your-random-ntfy-topic
   EOF
   sudo chmod 600 /opt/meeting-crm-worker/.env
   ```

   > If `agy` is installed in a non-standard path (e.g. `~/.local/bin/agy` or `/usr/local/bin/agy`), add `AGY_BIN=/full/path/to/agy` to `/opt/meeting-crm-worker/.env` and ensure the systemd `User=` matches the OS user that has Antigravity CLI authenticated.

3. Install and start the unit file:

   ```bash
   sudo cp worker/meeting-crm-worker.service /etc/systemd/system/meeting-crm-worker.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now meeting-crm-worker
   ```

4. Check status and logs:

   ```bash
   sudo systemctl status meeting-crm-worker
   sudo journalctl -u meeting-crm-worker -f
   ```
