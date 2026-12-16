import type { Meeting } from "./types";

export const SEED_MEETINGS: Meeting[] = [
  {
    id: "mtg-meridian-pilot-01",
    title: "Meridian FinTech — Q1 Pilot & Onboarding Sync",
    date: "2026-12-12T10:30:00.000Z",
    startsAt: "2026-12-12T10:30:00.000Z",
    endsAt: "2026-12-12T11:08:00.000Z",
    durationMinutes: 38,
    agenda:
      "Finalize Q1 pilot rollout timeline, resolve KYC webhook staging credentials, and confirm pilot seat terms.",
    status: "completed",
    attendees: [
      {
        name: "Aarav Mehta",
        email: "aarav@meridianfin.in",
        role: "VP Operations, Meridian FinTech",
      },
      {
        name: "Priya Nair",
        email: "priya@meridianfin.in",
        role: "Product Lead, Meridian FinTech",
      },
      {
        name: "Rohan Kapoor",
        email: "rohan@company.io",
        role: "Account Executive",
      },
    ],
    transcript: `Rohan Kapoor: Morning Aarav, morning Priya. Thanks for hopping on. Aaj ka main agenda hai Q1 pilot rollout timeline finalize karna aur onboarding blockers clear karna.
Aarav Mehta: Haan Rohan, onboarding flow toh overall smooth lag raha hai, but humari ops team ko ek concern hai—branch managers ko Monday demo se pehle WhatsApp ya email reminder chahiye, warna adoption slow ho jayega.
Priya Nair: Exactly. Plus jo KYC webhook integration hai, usmein staging credentials abhi tak nahi aaye hain. Agar Friday EOD tak sandbox keys mil jayein toh humari engineering team weekend pe test kar legi.
Rohan Kapoor: Got it. Sandbox keys main aaj evening tak provision karwa deta hoon, aur reminder workflow ke liye hum automated T-24h email + calendar ping enable kar sakte hain for the pilot cohort.
Aarav Mehta: Perfect, that works. Pricing side pe bhi confirm kar lo—pilot mein 25 seats included hain for 60 days, aur agar conversion hota hai toh annual plan pe volume discount apply hoga, right?
Rohan Kapoor: Yes, 25 seats complimentary during the 60-day pilot, aur annual rollout pe 15% volume tier locked rahega if signed before January 31.
Priya Nair: Awesome. Let's lock Monday 11 AM IST for the branch manager kickoff call.`,
    summary:
      "Reviewed the Q1 pilot rollout timeline and onboarding requirements with Meridian FinTech. The client confirmed the onboarding flow looks good overall but requested automated pre-demo reminders for branch managers and staging KYC webhook sandbox credentials before the weekend. Commercial terms for the 60-day, 25-seat pilot and a 15% annual volume discount (if signed by January 31) were reconfirmed.",
    decisions: [
      "Lock the branch manager kickoff demo for Monday at 11:00 AM IST.",
      "Enable automated 24-hour pre-demo email and calendar reminders for the pilot cohort.",
      "Maintain 25 complimentary pilot seats for 60 days with a 15% annual volume discount valid through January 31.",
    ],
    actionItems: [
      {
        id: "ai-meridian-1",
        task: "Provision and share KYC webhook staging sandbox credentials",
        owner: "Rohan Kapoor",
        dueDate: "2026-12-13",
        completed: true,
      },
      {
        id: "ai-meridian-2",
        task: "Configure automated T-24h reminder notifications for pilot branch managers",
        owner: "Rohan Kapoor",
        dueDate: "2026-12-14",
        completed: false,
      },
      {
        id: "ai-meridian-3",
        task: "Run weekend staging webhook verification tests with Meridian engineering",
        owner: "Priya Nair",
        dueDate: "2026-12-15",
        completed: false,
      },
    ],
    followUpEmail: {
      subject: "Follow-up: Meridian FinTech Q1 Pilot Kickoff & Sandbox Access",
      body: `Hi Aarav and Priya,

Thank you for taking the time to sync today on the Meridian FinTech Q1 pilot rollout.

Here is a quick recap of what we aligned on:
- Kickoff Demo: Scheduled for Monday at 11:00 AM IST with the branch managers.
- Pre-Demo Reminders: We will enable automated 24-hour email and calendar reminders for the pilot cohort.
- Commercial Terms: 25 complimentary seats for the 60-day pilot, with a 15% volume discount on the annual plan if signed before January 31.

Next Steps:
1. I will share the KYC webhook staging sandbox credentials by end of day today.
2. Priya's team will validate the webhook integration over the weekend.

Looking forward to Monday's kickoff!

Best regards,
Rohan Kapoor`,
    },
    emailTimeline: [
      {
        id: "eml-meridian-1",
        direction: "outbound",
        subject: "Agenda: Meridian FinTech Q1 Pilot & Onboarding Sync",
        participants: ["rohan@company.io", "aarav@meridianfin.in", "priya@meridianfin.in"],
        snippet:
          "Shared the pre-read deck covering pilot seat allocation, KYC webhook architecture, and kickoff milestones.",
        sentAt: "2026-12-11T14:20:00.000Z",
        status: "sent",
      },
      {
        id: "eml-meridian-2",
        direction: "inbound",
        subject: "Re: Agenda: Meridian FinTech Q1 Pilot & Onboarding Sync",
        participants: ["priya@meridianfin.in", "rohan@company.io"],
        snippet:
          "Confirmed engineering availability for weekend staging tests and requested branch manager reminder cadence.",
        sentAt: "2026-12-12T06:45:00.000Z",
        status: "received",
      },
    ],
    createdAt: "2026-12-12T11:12:00.000Z",
    updatedAt: "2026-12-12T11:12:00.000Z",
  },
  {
    id: "mtg-acme-renewal-02",
    title: "Acme Logistics — Annual Renewal & Tier Expansion",
    date: "2026-12-09T15:00:00.000Z",
    startsAt: "2026-12-09T15:00:00.000Z",
    endsAt: "2026-12-09T15:42:00.000Z",
    durationMinutes: 42,
    agenda:
      "Review 11-month adoption metrics, 65-seat expansion, Okta SSO pricing tiers, and MSA sign-off target.",
    status: "completed",
    attendees: [
      {
        name: "Vikram Desai",
        email: "vikram@acmelogistics.com",
        role: "Head of IT, Acme Logistics",
      },
      {
        name: "Sneha Iyer",
        email: "sneha@acmelogistics.com",
        role: "Procurement Manager",
      },
      {
        name: "Rohan Kapoor",
        email: "rohan@company.io",
        role: "Account Executive",
      },
    ],
    transcript: `Rohan Kapoor: Thanks Vikram and Sneha for joining. We wanted to review Acme's usage over the past 11 months and align on the upcoming annual renewal.
Vikram Desai: Usage has been strong—our regional hubs are logging around 180 calls a week, and the automated summaries saved our ops leads hours every Friday. Main ask for next year is adding SSO via Okta and expanding from 40 to 65 seats.
Sneha Iyer: From procurement, we need the updated MSA redlines reviewed by legal and a consolidated single-invoice schedule for the 65 seats. Also, can we keep the per-seat rate flat despite moving to the Enterprise SSO tier?
Rohan Kapoor: I checked with our finance desk ahead of the call. If you commit to a 24-month term at 65 seats, we can include Okta SSO at your current per-seat rate. For a 12-month term, there's a modest 8% uplift for the SSO bundle.
Vikram Desai: The 24-month option sounds attractive if our SLA uptime guarantee stays at 99.9%.
Sneha Iyer: Send over both 12-month and 24-month order forms plus the SOC 2 Type II report so legal can sign off by December 18.`,
    summary:
      "Conducted the annual renewal review with Acme Logistics. The customer reported strong adoption (180+ weekly calls across regional hubs) and requested expanding from 40 to 65 seats with Okta SSO support. Presented two commercial paths: flat per-seat pricing on a 24-month commitment or an 8% uplift on a 12-month renewal, while maintaining the 99.9% SLA.",
    decisions: [
      "Expand Acme Logistics license count from 40 to 65 seats upon renewal.",
      "Provide dual quote options: 24-month flat per-seat with Okta SSO included, or 12-month with 8% Enterprise SSO uplift.",
      "Target legal and procurement sign-off by December 18.",
    ],
    actionItems: [
      {
        id: "ai-acme-1",
        task: "Send 12-month and 24-month renewal order forms for 65 seats",
        owner: "Rohan Kapoor",
        dueDate: "2026-12-10",
        completed: true,
      },
      {
        id: "ai-acme-2",
        task: "Attach latest SOC 2 Type II report and 99.9% SLA addendum",
        owner: "Rohan Kapoor",
        dueDate: "2026-12-11",
        completed: true,
      },
      {
        id: "ai-acme-3",
        task: "Complete legal review of MSA redlines and confirm term selection",
        owner: "Sneha Iyer",
        dueDate: "2026-12-18",
        completed: false,
      },
    ],
    followUpEmail: {
      subject: "Acme Logistics Renewal: 65-Seat Order Forms & SOC 2 Documentation",
      body: `Hi Vikram and Sneha,

Great speaking with you both today about Acme Logistics' renewal and seat expansion.

As discussed, we have prepared two renewal options for 65 seats with Okta SSO and our 99.9% uptime SLA:
1. 24-Month Term: Flat per-seat pricing (Okta SSO included at no extra per-seat cost).
2. 12-Month Term: 8% Enterprise SSO tier uplift with single consolidated annual invoicing.

I will send over both order forms along with our SOC 2 Type II report and updated MSA redlines tomorrow so your legal team can target sign-off by December 18.

Best regards,
Rohan Kapoor`,
    },
    emailTimeline: [
      {
        id: "eml-acme-1",
        direction: "outbound",
        subject: "Acme Logistics Q4 Usage Summary & Renewal Options",
        participants: ["rohan@company.io", "vikram@acmelogistics.com", "sneha@acmelogistics.com"],
        snippet:
          "Sent 11-month adoption metrics (180 calls/week) and preliminary Enterprise SSO pricing options.",
        sentAt: "2026-12-08T11:00:00.000Z",
        status: "sent",
      },
      {
        id: "eml-acme-2",
        direction: "outbound",
        subject: "Acme Logistics Renewal: 65-Seat Order Forms & SOC 2 Documentation",
        participants: ["rohan@company.io", "sneha@acmelogistics.com", "vikram@acmelogistics.com"],
        snippet:
          "Delivered 12-month and 24-month order forms, SOC 2 Type II PDF, and SLA addendum.",
        sentAt: "2026-12-10T09:30:00.000Z",
        status: "sent",
      },
    ],
    createdAt: "2026-12-09T15:48:00.000Z",
    updatedAt: "2026-12-10T09:30:00.000Z",
  },
];
