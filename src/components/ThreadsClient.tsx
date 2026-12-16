"use client";

import { DailyFinalCheck, ThreadsList, useTrails } from "./TrailsPanel";
import type { EmailThreadSummary, RelayAlert } from "@/lib/trails";

export function ThreadsClient({
  initialThreads,
  initialAlerts,
  meetingTitles,
  googleConnected,
}: {
  initialThreads: EmailThreadSummary[];
  initialAlerts: RelayAlert[];
  meetingTitles: Record<string, string>;
  googleConnected: boolean;
}) {
  const { data } = useTrails();
  const threads = data?.threads ?? initialThreads;
  const alerts = data?.alerts ?? initialAlerts;
  const connected = data?.googleConnected ?? googleConnected;
  const missed = threads.filter((t) => t.health === "missed").length;
  const quiet = threads.filter((t) => t.health === "quiet").length;
  const linked = threads.filter((t) => t.linkedMeetingIds.length > 0).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {[
          { label: "Connected threads", value: threads.length },
          { label: "Linked to meetings", value: linked },
          { label: "Missed cadence", value: missed },
          { label: "Gone quiet", value: quiet },
        ].map((s) => (
          <div key={s.label} className="card p-5">
            <p className="text-[32px] font-bold leading-none tracking-tight">
              {s.value}
            </p>
            <p className="mt-1.5 text-sm font-semibold">{s.label}</p>
          </div>
        ))}
      </div>
      <DailyFinalCheck alerts={alerts} googleConnected={connected} />
      <section className="card p-5 sm:p-6">
        <h3 className="text-[17px] font-bold tracking-tight">
          All email threads
        </h3>
        <p className="mt-0.5 text-[13px] text-[var(--text-3)]">
          Linked automatically by participants, subject, agenda and timing.
          Daily report threads show cadence and missed days.
        </p>
        <div className="mt-2">
          <ThreadsList
            threads={threads}
            meetingTitles={meetingTitles}
            googleConnected={connected}
          />
        </div>
      </section>
    </div>
  );
}
