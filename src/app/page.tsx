import { Suspense } from "react";
import { connection } from "next/server";
import { AppShell } from "@/components/AppShell";
import { DashboardClient } from "@/components/DashboardClient";
import { meetingStore } from "@/lib/storage";
import { slimMeetings } from "@/lib/slim";

async function DashboardContent() {
  await connection();
  const [meetings, contacts] = await Promise.all([
    meetingStore.listMeetings(),
    meetingStore.listContacts(),
  ]);

  return (
    <DashboardClient
      initialMeetings={slimMeetings(meetings)}
      contactCount={contacts.length}
    />
  );
}

export default function DashboardPage() {
  return (
    <AppShell
      title="Dashboard"
      subtitle="Meetings, MOMs and follow-ups at a glance"
    >
      <Suspense
        fallback={
          <div className="space-y-4">
            <div className="skeleton h-16 w-72 max-w-full" />
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="skeleton h-[168px] !rounded-[20px]" />
              ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-5">
              <div className="skeleton h-72 !rounded-[20px] lg:col-span-3" />
              <div className="skeleton h-72 !rounded-[20px] lg:col-span-2" />
            </div>
            <div className="skeleton h-80 !rounded-[20px]" />
          </div>
        }
      >
        <DashboardContent />
      </Suspense>
    </AppShell>
  );
}
