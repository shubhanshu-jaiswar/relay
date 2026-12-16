import type { Pool as PgPool } from "pg";
import { normalizeMeetingRecord } from "./format";
import { SEED_MEETINGS } from "./seed";

let pgPool: PgPool | null = null;
let pgReady: Promise<void> | null = null;

/**
 * Return the shared Postgres connection pool, initializing the meetings and
 * settings tables (and seeding initial meetings if empty) on first access.
 */
export async function getPool(): Promise<PgPool> {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured.");
  }

  if (!pgPool) {
    const { Pool } = await import("pg");
    const url = process.env.DATABASE_URL;
    const isLocal = /localhost|127\.0\.0\.1/.test(url);
    pgPool = new Pool({
      connectionString: url,
      max: 3,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
    });
  }

  if (!pgReady) {
    // reset below on failure so a transient Neon error does not poison the instance
    pgReady = (async () => {
      await pgPool!.query(
        `CREATE TABLE IF NOT EXISTS meeting_crm_meetings (
           id text PRIMARY KEY,
           status text NOT NULL,
           starts_at timestamptz,
           ends_at timestamptz,
           data jsonb NOT NULL,
           created_at timestamptz NOT NULL DEFAULT now(),
           updated_at timestamptz NOT NULL DEFAULT now()
         )`
      );
      await pgPool!.query(
        `ALTER TABLE meeting_crm_meetings
           ADD COLUMN IF NOT EXISTS starts_at timestamptz,
           ADD COLUMN IF NOT EXISTS ends_at timestamptz`
      );
      await pgPool!.query(
        `CREATE INDEX IF NOT EXISTS idx_meeting_crm_meetings_starts_at
           ON meeting_crm_meetings (starts_at)`
      );
      await pgPool!.query(
        `CREATE TABLE IF NOT EXISTS meeting_crm_settings (
           key text PRIMARY KEY,
           value jsonb NOT NULL,
           updated_at timestamptz NOT NULL DEFAULT now()
         )`
      );
      await pgPool!.query(
        `CREATE TABLE IF NOT EXISTS agent_activity (
           id text PRIMARY KEY,
           ts timestamptz NOT NULL DEFAULT now(),
           actor text NOT NULL,
           action text NOT NULL,
           "meetingId" text,
           detail text NOT NULL DEFAULT ''
         )`
      );
      await pgPool!.query(
        `CREATE INDEX IF NOT EXISTS idx_agent_activity_ts
           ON agent_activity (ts DESC)`
      );
      await pgPool!.query(
        `UPDATE meeting_crm_meetings
         SET
           starts_at = COALESCE(
             starts_at,
             CASE
               WHEN NULLIF(data->>'startsAt', '') IS NOT NULL THEN (data->>'startsAt')::timestamptz
               WHEN NULLIF(data->>'date', '') IS NOT NULL THEN (data->>'date')::timestamptz
               ELSE created_at
             END
           ),
           ends_at = COALESCE(
             ends_at,
             CASE
               WHEN NULLIF(data->>'endsAt', '') IS NOT NULL THEN (data->>'endsAt')::timestamptz
               ELSE COALESCE(
                 starts_at,
                 CASE
                   WHEN NULLIF(data->>'startsAt', '') IS NOT NULL THEN (data->>'startsAt')::timestamptz
                   WHEN NULLIF(data->>'date', '') IS NOT NULL THEN (data->>'date')::timestamptz
                   ELSE created_at
                 END
               ) + (COALESCE(NULLIF(data->>'durationMinutes', '')::int, 30) * interval '1 minute')
             END
           )
         WHERE starts_at IS NULL OR ends_at IS NULL`
      );
      const { rows } = await pgPool!.query(
        "SELECT count(*)::int AS n FROM meeting_crm_meetings"
      );
      if (rows[0].n === 0) {
        for (const rawSeed of SEED_MEETINGS) {
          const m = normalizeMeetingRecord(rawSeed);
          await pgPool!.query(
            "INSERT INTO meeting_crm_meetings (id, status, starts_at, ends_at, data) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING",
            [m.id, m.status, m.startsAt, m.endsAt, JSON.stringify(m)]
          );
        }
      }
    })();
    pgReady.catch(() => { pgReady = null; });
  }

  await pgReady;
  return pgPool;
}
