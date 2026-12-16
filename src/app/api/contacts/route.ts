import { NextResponse } from "next/server";
import { meetingStore } from "@/lib/storage";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q") ?? undefined;
  const contacts = await meetingStore.listContacts(query);
  return NextResponse.json({ contacts });
}
