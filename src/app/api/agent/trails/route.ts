import { agentOk, requireAgentAuth } from "@/lib/agent-api";
import { buildTrail } from "@/lib/trails";
import { loadTrailsSnapshot } from "@/lib/trails-server";

/** GET /api/agent/trails[?meetingId=] — threads, ratings, per-meeting trail. */
export async function GET(request: Request) {
  const denied = requireAgentAuth(request);
  if (denied) return denied;
  const { searchParams } = new URL(request.url);
  const meetingId = searchParams.get("meetingId")?.trim();
  const snapshot = await loadTrailsSnapshot();
  if (meetingId) {
    const meeting = snapshot.meetings.find((m) => m.id === meetingId);
    if (!meeting) {
      return agentOk({ meeting: null, trail: [], rating: null, threads: [] });
    }
    return agentOk({
      meeting: { id: meeting.id, title: meeting.title, status: meeting.status },
      trail: buildTrail(meeting, snapshot.threads),
      rating: snapshot.ratings[meeting.id] ?? null,
      threads: snapshot.threads.filter((t) =>
        t.linkedMeetingIds.includes(meeting.id)
      ),
    });
  }
  return agentOk({
    threads: snapshot.threads.map((t) => ({
      threadKey: t.threadKey,
      subject: t.subject,
      owner: t.owner,
      participants: t.participants,
      messageCount: t.messageCount,
      lastAt: t.lastAt,
      lastDirection: t.lastDirection,
      linkedMeetingIds: t.linkedMeetingIds,
      health: t.health,
      quietDays: t.quietDays,
      cadence: t.cadence
        ? {
            label: t.cadence.label,
            intervalDays: t.cadence.intervalDays,
            missedDay: t.cadence.missedDay,
            nextExpectedDay: t.cadence.nextExpectedDay,
          }
        : undefined,
    })),
    ratings: snapshot.ratings,
    googleConnected: snapshot.googleConnected,
    cacheFetchedAt: snapshot.cacheFetchedAt,
  });
}
