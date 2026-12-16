import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { NewMeetingClient } from "@/components/NewMeetingClient";

export default function NewMeetingPage() {
  return (
    <AppShell
      title="New Meeting"
      subtitle="Record audio or upload a recording to transcribe and queue for automatic summary"
      actions={
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Back to Meetings</span>
          <span className="sm:hidden">Back</span>
        </Link>
      }
    >
      <Suspense
        fallback={
          <div className="h-96 skeleton" />
        }
      >
        <NewMeetingClient />
      </Suspense>
    </AppShell>
  );
}
