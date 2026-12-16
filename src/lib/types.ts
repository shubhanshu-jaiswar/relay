export type MeetingStatus =
  | "completed"
  | "pending_summary"
  | "processing"
  | "scheduled"
  | "draft";

export interface Attendee {
  name: string;
  email?: string;
  role?: string;
}

export interface ActionItem {
  id: string;
  task: string;
  owner: string;
  dueDate: string;
  completed: boolean;
}

export interface FollowUpEmail {
  subject: string;
  body: string;
}

export interface LinkedEmailEvent {
  id: string;
  gmailMessageId?: string;
  threadId?: string;
  direction: "outbound" | "inbound";
  trailDirection?: "pre" | "post";
  from?: string;
  date?: string;
  subject: string;
  participants: string[];
  snippet: string;
  sentAt: string;
  status: "sent" | "received" | "drafted";
  source?: "gmail" | "manual";
}

export interface ThreadLink {
  /** Stable key: gmail thread id when known, else normalised subject key. */
  threadKey: string;
  gmailThreadId?: string;
  subject: string;
  /** 0..1 */
  confidence: number;
  reasons: string[];
  source: "auto" | "manual";
  linkedAt: string;
  /** Manual unlink tombstone so auto-linking does not re-add it. */
  dismissed?: boolean;
}

/** One Gmail message cached during sync, for thread/cadence analysis. */
export interface CachedGmailMessage {
  gmailMessageId: string;
  threadId?: string;
  subject: string;
  from?: string;
  participants: string[];
  snippet: string;
  sentAt: string;
  direction: "outbound" | "inbound";
}

export interface GmailThreadCache {
  fetchedAt: string;
  email: string;
  messages: CachedGmailMessage[];
}

export interface Meeting {
  id: string;
  title: string;
  /** Organiser name/email when known (calendar sync or manual). */
  organizer?: string;
  /** Who owns sending the MOM. Defaults to organiser/owner display logic. */
  momOwner?: string;
  /** When the MOM/follow-up was actually sent via Gmail. */
  momSentAt?: string;
  threadLinks?: ThreadLink[];
  date: string;
  startsAt?: string;
  endsAt?: string;
  durationMinutes?: number;
  agenda?: string;
  location?: string;
  meetLink?: string;
  googleEventId?: string;
  /** Source calendar; sync imports the primary calendar only. */
  googleCalendarId?: string;
  /** Series id when this meeting is one instance of a recurring event. */
  googleRecurringEventId?: string;
  summaryProvider?: string;
  status: MeetingStatus;
  attendees: Attendee[];
  transcript: string;
  /** Segment-paragraphed transcript with [mm:ss] turn hints. Raw stays in transcript. */
  cleanedTranscript?: string;
  summary: string;
  decisions: string[];
  openQuestions?: string[];
  actionItems: ActionItem[];
  followUpEmail: FollowUpEmail;
  emailTimeline: LinkedEmailEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateMeetingInput {
  title: string;
  organizer?: string;
  momOwner?: string;
  momSentAt?: string;
  threadLinks?: ThreadLink[];
  date?: string;
  startsAt?: string;
  endsAt?: string;
  durationMinutes?: number;
  agenda?: string;
  location?: string;
  meetLink?: string;
  googleEventId?: string;
  /** Source calendar; sync imports the primary calendar only. */
  googleCalendarId?: string;
  /** Series id when this meeting is one instance of a recurring event. */
  googleRecurringEventId?: string;
  summaryProvider?: string;
  status?: MeetingStatus;
  attendees: Attendee[];
  transcript: string;
  /** Segment-paragraphed transcript with [mm:ss] turn hints. Raw stays in transcript. */
  cleanedTranscript?: string;
  summary: string;
  decisions: string[];
  openQuestions?: string[];
  actionItems: Array<Omit<ActionItem, "id"> & { id?: string }>;
  followUpEmail: FollowUpEmail;
  emailTimeline?: LinkedEmailEvent[];
}

export interface UpdateMeetingInput {
  title?: string;
  organizer?: string;
  momOwner?: string;
  momSentAt?: string;
  threadLinks?: ThreadLink[];
  date?: string;
  startsAt?: string;
  endsAt?: string;
  durationMinutes?: number;
  agenda?: string;
  location?: string;
  meetLink?: string;
  googleEventId?: string;
  /** Source calendar; sync imports the primary calendar only. */
  googleCalendarId?: string;
  /** Series id when this meeting is one instance of a recurring event. */
  googleRecurringEventId?: string;
  summaryProvider?: string;
  status?: MeetingStatus;
  attendees?: Attendee[];
  transcript?: string;
  cleanedTranscript?: string;
  summary?: string;
  decisions?: string[];
  openQuestions?: string[];
  actionItems?: ActionItem[];
  followUpEmail?: FollowUpEmail;
  emailTimeline?: LinkedEmailEvent[];
}

export interface ContactSummary {
  key: string;
  name: string;
  email?: string;
  role?: string;
  meetingCount: number;
  lastMetAt: string;
  meetings: Array<{
    id: string;
    title: string;
    date: string;
    status: MeetingStatus;
  }>;
}
