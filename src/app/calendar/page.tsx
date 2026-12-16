import { Suspense } from "react";
import { connection } from "next/server";
import { AppShell } from "@/components/AppShell";
import { CalendarClient } from "@/components/CalendarClient";
import { meetingStore } from "@/lib/storage";
import { slimMeetings } from "@/lib/slim";

async function CalendarContent() {
  await connection();
  const meetings = await meetingStore.listMeetings();
  return <CalendarClient initialMeetings={slimMeetings(meetings)} />;
}

export default function CalendarPage() {
  return (
    <AppShell title="Calendar" subtitle="Join, record and get the MOM automatically">
      <Suspense
        fallback={
          <div className="space-y-3"><div className="skeleton h-16 !rounded-[20px]" /><div className="skeleton h-[620px] !rounded-[20px]" /></div>
        }
      >
        <CalendarContent />
      </Suspense>
    </AppShell>
  );
}
