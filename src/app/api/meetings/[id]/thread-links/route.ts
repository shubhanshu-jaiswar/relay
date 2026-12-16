import { NextResponse } from "next/server";
import { meetingStore } from "@/lib/storage";
import type { ThreadLink } from "@/lib/types";

/** Manual link/unlink of an email thread on a meeting. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  let body: {
    action?: string;
    threadKey?: string;
    gmailThreadId?: string;
    subject?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const threadKey = body.threadKey?.trim();
  if (!threadKey || (body.action !== "link" && body.action !== "unlink")) {
    return NextResponse.json(
      { error: "action (link|unlink) and threadKey are required." },
      { status: 400 }
    );
  }
  const meeting = await meetingStore.getMeetingById(id);
  if (!meeting) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }
  const links = [...(meeting.threadLinks ?? [])];
  const idx = links.findIndex((l) => l.threadKey === threadKey);
  if (body.action === "link") {
    const link: ThreadLink = {
      threadKey,
      gmailThreadId: body.gmailThreadId,
      subject: body.subject?.trim() || "Linked thread",
      confidence: 1,
      reasons: ["Linked manually"],
      source: "manual",
      linkedAt: new Date().toISOString(),
    };
    if (idx >= 0) links[idx] = link;
    else links.push(link);
  } else if (idx >= 0) {
    links[idx] = { ...links[idx], dismissed: true, source: "manual" };
  } else {
    links.push({
      threadKey,
      gmailThreadId: body.gmailThreadId,
      subject: body.subject?.trim() || "Dismissed thread",
      confidence: 0,
      reasons: ["Unlinked manually"],
      source: "manual",
      linkedAt: new Date().toISOString(),
      dismissed: true,
    });
  }
  const updated = await meetingStore.updateMeeting(id, { threadLinks: links });
  return NextResponse.json({ ok: true, meeting: updated });
}
