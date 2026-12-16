import {
  agentOk,
  collectActionItemsAcrossMeetings,
  requireAgentAuth,
} from "@/lib/agent-api";
import { getFallbackProviderStatuses } from "@/lib/ai-router";
import { resolveMeetingWindow } from "@/lib/format";
import { getGoogleConnectionStatus } from "@/lib/settings";
import { meetingStore } from "@/lib/storage";
import { loadTrailsSnapshot } from "@/lib/trails-server";
import type { MeetingStatus } from "@/lib/types";

export async function GET(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;

  const [meetings, googleStatus] = await Promise.all([
    meetingStore.listMeetings(),
    getGoogleConnectionStatus(),
  ]);

  const byStatus: Record<MeetingStatus, number> = {
    completed: 0,
    pending_summary: 0,
    processing: 0,
    scheduled: 0,
    draft: 0,
  };

  for (const m of meetings) {
    byStatus[m.status] = (byStatus[m.status] ?? 0) + 1;
  }

  const nowMs = Date.now();
  const upcomingMeetings = meetings
    .filter((m) => {
      const win = resolveMeetingWindow(m);
      return win.start.getTime() >= nowMs && m.status !== "draft";
    })
    .sort(
      (a, b) =>
        resolveMeetingWindow(a).start.getTime() -
        resolveMeetingWindow(b).start.getTime()
    )
    .slice(0, 10)
    .map((m) => ({
      id: m.id,
      title: m.title,
      startsAt: m.startsAt || m.date,
      endsAt: m.endsAt,
      status: m.status,
      attendees: m.attendees,
      meetLink: m.meetLink,
    }));

  const { openCount, overdueCount } = collectActionItemsAcrossMeetings(
    meetings,
    "open"
  );

  const aiProviders = getFallbackProviderStatuses();
  const snapshot = await loadTrailsSnapshot();
  const ratedScores = Object.values(snapshot.ratings)
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => r.score);

  return agentOk({
    totalMeetings: meetings.length,
    byStatus,
    openActionsCount: openCount,
    overdueActionsCount: overdueCount,
    upcomingMeetingsCount: upcomingMeetings.length,
    upcomingMeetings,
    google: googleStatus,
    aiProviders,
    configuredAiProviders: aiProviders.filter((p) => p.configured).map((p) => p.id),
    alertsCount: snapshot.alerts.length,
    alerts: snapshot.alerts,
    ratings: snapshot.ratings,
    averageMeetingRating:
      ratedScores.length > 0
        ? Math.round(ratedScores.reduce((a, b) => a + b, 0) / ratedScores.length)
        : null,
    threadsCount: snapshot.threads.length,
  });
}
