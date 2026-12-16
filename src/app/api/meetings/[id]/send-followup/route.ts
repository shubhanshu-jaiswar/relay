import { NextResponse } from "next/server";
import { sendFollowUpViaGmail } from "@/lib/google";
import { isGoogleConfigured } from "@/lib/settings";
import { meetingStore } from "@/lib/storage";

interface SendFollowUpBody {
  to?: unknown;
  cc?: unknown;
  subject?: unknown;
  body?: unknown;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isGoogleConfigured()) {
    return NextResponse.json(
      { error: "Google OAuth is not configured in environment." },
      { status: 503 }
    );
  }

  const { id } = await context.params;
  const meeting = await meetingStore.getMeetingById(id);
  if (!meeting) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }

  let payload: SendFollowUpBody;
  try {
    payload = (await request.json()) as SendFollowUpBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const to = Array.isArray(payload.to)
    ? payload.to.filter((e): e is string => typeof e === "string" && e.trim().length > 0)
    : [];
  const cc = Array.isArray(payload.cc)
    ? payload.cc.filter((e): e is string => typeof e === "string" && e.trim().length > 0)
    : [];
  const subject = typeof payload.subject === "string" ? payload.subject.trim() : "";
  const body = typeof payload.body === "string" ? payload.body.trim() : "";

  if (to.length === 0) {
    return NextResponse.json(
      { error: "At least one recipient email is required." },
      { status: 400 }
    );
  }
  if (!subject || !body) {
    return NextResponse.json(
      { error: "Subject and body are required." },
      { status: 400 }
    );
  }

  try {
    const result = await sendFollowUpViaGmail({
      meeting,
      to,
      cc,
      subject,
      body,
    });
    return NextResponse.json({
      ok: true,
      meeting: result.meeting,
      messageId: result.messageId,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to send email via Gmail.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
