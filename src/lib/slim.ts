import type { Meeting } from "./types";

/** List-view projection: transcripts and email timelines are the heavy
 *  fields (a 1-hour meeting transcript is ~50 KB). Shipping them to
 *  dashboard/calendar/audiences made every page load carry megabytes
 *  at 100+ meetings. Detail views fetch the full meeting by id. */
export function slimMeeting(m: Meeting): Meeting & { transcriptChars: number } {
  return {
    ...m,
    transcript: "",
    cleanedTranscript: undefined,
    emailTimeline: [],
    transcriptChars: m.transcript?.length ?? 0,
  };
}
export const slimMeetings = (ms: Meeting[]) => ms.map(slimMeeting);
