import { NextResponse } from "next/server";
import { recordAgentActivity } from "@/lib/activity";
import { verifyWorkerRequest } from "@/lib/auth";
import { meetingStore } from "@/lib/storage";
import type { ActionItem, FollowUpEmail } from "@/lib/types";

interface CompleteJobBody {
  summary?: unknown;
  decisions?: unknown;
  openQuestions?: unknown;
  actionItems?: unknown;
  followUpEmail?: unknown;
  summaryProvider?: unknown;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = verifyWorkerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  const existing = await meetingStore.getMeetingById(id);
  if (!existing) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }

  let body: CompleteJobBody;
  try {
    body = (await request.json()) as CompleteJobBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const summary =
    typeof body.summary === "string" ? body.summary.trim() : "";
  if (!summary) {
    return NextResponse.json(
      { error: "summary is required and must be a non-empty string." },
      { status: 400 }
    );
  }

  const decisions = Array.isArray(body.decisions)
    ? body.decisions
        .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
        .map((d) => d.trim())
    : [];

  const openQuestions = Array.isArray(body.openQuestions)
    ? body.openQuestions.filter((d): d is string => typeof d === "string" && d.trim().length > 0).map((d) => d.trim())
    : [];
  const stamp = Date.now();
  const actionItems: ActionItem[] = Array.isArray(body.actionItems)
    ? body.actionItems
        .filter(
          (item): item is Record<string, unknown> =>
            typeof item === "object" && item !== null
        )
        .map((item, idx) => ({
          id:
            typeof item.id === "string" && item.id.trim()
              ? item.id.trim()
              : `ai-${id}-${stamp}-${idx + 1}`,
          task: typeof item.task === "string" ? item.task.trim() : "",
          owner:
            typeof item.owner === "string" && item.owner.trim()
              ? item.owner.trim()
              : "Unassigned",
          dueDate:
            typeof item.dueDate === "string" && item.dueDate.trim()
              ? item.dueDate.trim()
              : "TBD",
          completed: Boolean(item.completed),
        }))
        .filter((item) => item.task.length > 0)
    : [];

  const rawEmail =
    typeof body.followUpEmail === "object" && body.followUpEmail !== null
      ? (body.followUpEmail as Record<string, unknown>)
      : {};

  const followUpEmail: FollowUpEmail = {
    subject:
      typeof rawEmail.subject === "string" && rawEmail.subject.trim()
        ? rawEmail.subject.trim()
        : `Follow-up: ${existing.title}`,
    body:
      typeof rawEmail.body === "string" && rawEmail.body.trim()
        ? rawEmail.body.trim()
        : "",
  };

  const summaryProvider =
    typeof body.summaryProvider === "string" && body.summaryProvider.trim()
      ? body.summaryProvider.trim()
      : "antigravity";

  if (existing.status !== "pending_summary" && existing.status !== "processing") {
    return NextResponse.json({ error: `Meeting is ${existing.status}, not awaiting summary. Refusing to overwrite.` }, { status: 409 });
  }
  const updated = await meetingStore.updateMeeting(id, {
    summary,
    decisions: decisions.length ? decisions : existing.decisions,
    openQuestions: openQuestions.length ? openQuestions : existing.openQuestions,
    actionItems: actionItems.length ? actionItems : existing.actionItems,
    followUpEmail,
    summaryProvider,
    status: "completed",
  });

  if (!updated) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }

  await recordAgentActivity({
    actor: "system",
    action: "summarise_meeting",
    meetingId: id,
    detail: `Worker summarised "${updated.title}" via ${summaryProvider}`,
  });

  return NextResponse.json({ meeting: updated });
}
