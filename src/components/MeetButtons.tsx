"use client";

import { Mic, Video } from "lucide-react";
import type { Meeting } from "@/lib/types";

export function isValidMeetLink(link: string): boolean {
  return /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?.*)?$/i.test(
    link.trim()
  );
}

/** Join opens Meet in a new tab. Join & Record also opens the CRM recorder
 *  pre-attached to this meeting (same meeting, no duplicate) with autostart. */
export function MeetButtons({
  meeting,
  compact = false,
}: {
  meeting: Pick<Meeting, "id" | "meetLink">;
  compact?: boolean;
}) {
  if (!meeting.meetLink) return null;
  const recordUrl = `/meetings/new?mode=record&autostart=1&meetingId=${encodeURIComponent(meeting.id)}`;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <a
        href={meeting.meetLink}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="btn !min-h-[40px] !px-4 !text-[13px] bg-[var(--blue)] text-white shadow-[0_6px_16px_-6px_rgba(21,112,239,0.6)] hover:bg-[#175cd3]"
      >
        <Video className="h-4 w-4" /> Join Google Meet
      </a>
      {!compact && (
        <a
          href={recordUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.stopPropagation();
            window.open(meeting.meetLink, "_blank", "noopener,noreferrer");
          }}
          className="btn btn-record !min-h-[40px] !px-4 !text-[13px]"
          title="Opens Meet and starts CRM recording attached to this meeting. If the Meet capture extension is installed it can capture tab audio; otherwise keep this tab's mic recording running."
        >
          <Mic className="h-4 w-4" /> Join &amp; Record
        </a>
      )}
    </span>
  );
}
