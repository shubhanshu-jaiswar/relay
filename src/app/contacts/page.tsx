import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ContactsClient } from "@/components/ContactsClient";
import { buildAudiences } from "@/lib/audiences";
import { meetingStore } from "@/lib/storage";

async function AudiencesContent({ initialSlug }: { initialSlug?: string }) {
  await connection();
  const meetings = await meetingStore.listMeetings();
  const { people, groups } = buildAudiences(meetings);
  return (
    <ContactsClient people={people} groups={groups} initialSlug={initialSlug} />
  );
}

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ audience?: string }>;
}) {
  const { audience } = await searchParams;
  return (
    <AppShell
      title="Audiences"
      subtitle="Your primary people and teams, with previous, current and next week meetings"
      actions={
        <Link
          href="/meetings/new"
          className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--foreground)] px-3.5 py-2 text-xs font-medium text-white shadow-[var(--shadow-xs)] transition-colors hover:bg-[#1d2939] sm:text-sm"
        >
          <Plus className="h-4 w-4" />
          <span>New Meeting</span>
        </Link>
      }
    >
      <Suspense
        fallback={
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-36 skeleton" />
            ))}
          </div>
        }
      >
        <AudiencesContent initialSlug={audience} />
      </Suspense>
    </AppShell>
  );
}
