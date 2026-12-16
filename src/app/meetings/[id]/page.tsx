import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { AppShell } from "@/components/AppShell";
import { MeetingDetailClient } from "@/components/MeetingDetailClient";
import { getGoogleConnectionStatus } from "@/lib/settings";
import { meetingStore } from "@/lib/storage";

async function MeetingDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const [meeting, googleStatus] = await Promise.all([
    meetingStore.getMeetingById(id),
    getGoogleConnectionStatus(),
  ]);
  if (!meeting) {
    notFound();
  }
  return (
    <MeetingDetailClient
      key={meeting.id}
      initialMeeting={meeting}
      initialGoogleStatus={googleStatus}
    />
  );
}

export default function MeetingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <AppShell
      title="Meeting Brief"
      subtitle="Transcript, summary, decisions, action items, and email timeline"
      actions={
        <Link
          href="/meetings/new?mode=record"
          className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-full bg-[var(--foreground)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1d2939] sm:text-sm"
        >
          New Meeting
        </Link>
      }
    >
      <Suspense
        fallback={
          <div className="space-y-4">
            <div className="h-32 skeleton" />
            <div className="h-96 skeleton" />
          </div>
        }
      >
        <MeetingDetailContent params={params} />
      </Suspense>
    </AppShell>
  );
}
