import { Suspense } from "react";
import { connection } from "next/server";
import { AppShell } from "@/components/AppShell";
import { ThreadsClient } from "@/components/ThreadsClient";
import { loadTrailsSnapshot } from "@/lib/trails-server";

async function ThreadsContent() {
  await connection();
  const snapshot = await loadTrailsSnapshot();
  return (
    <ThreadsClient
      initialThreads={snapshot.threads}
      initialAlerts={snapshot.alerts}
      meetingTitles={Object.fromEntries(
        snapshot.meetings.map((m) => [m.id, m.title])
      )}
      googleConnected={snapshot.googleConnected}
    />
  );
}

export default function ThreadsPage() {
  return (
    <AppShell
      title="Email Threads"
      subtitle="Gmail threads linked to meetings, with cadence and health"
    >
      <Suspense fallback={<div className="skeleton h-96 !rounded-[20px]" />}>
        <ThreadsContent />
      </Suspense>
    </AppShell>
  );
}
