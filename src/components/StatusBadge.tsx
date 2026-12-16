import type { MeetingStatus } from "@/lib/types";
import { getStatusLabel } from "@/lib/format";

const STATUS_STYLES: Record<MeetingStatus, string> = {
  completed:
    "bg-[#ecfdf3] text-[#067647] ring-1 ring-inset ring-[#a6f4c5]",
  pending_summary:
    "bg-[#fffaeb] text-[#b54708] ring-1 ring-inset ring-amber-600/25",
  processing: "bg-[#f4f3ff] text-[#6941c6] ring-1 ring-inset ring-violet-600/20",
  scheduled: "bg-[#eff4ff] text-[#175cd3] ring-1 ring-inset ring-blue-600/20",
  draft: "bg-[#f2f4f7] text-[var(--text-2)] ring-1 ring-inset ring-[var(--border)]",
};

const DOT_STYLES: Record<MeetingStatus, string> = {
  completed: "bg-[var(--green)]",
  pending_summary: "bg-amber-500 animate-pulse",
  processing: "bg-violet-500 animate-pulse",
  scheduled: "bg-blue-500",
  draft: "bg-[var(--text-3)]",
};

export function StatusBadge({ status }: { status: MeetingStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLES[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${DOT_STYLES[status]}`} />
      {getStatusLabel(status)}
    </span>
  );
}
