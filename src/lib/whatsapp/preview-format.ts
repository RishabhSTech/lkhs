/**
 * Every message the Lime Kraft Stays number sends, laid out the way WhatsApp
 * shows it, so the team can read them all in one place (Settings > WhatsApp
 * messages) and send themselves a copy. Pure: the caller passes in the
 * templates read from Meta and the sample booking.
 */
import type { WhatsAppTemplate } from "@/lib/whatsapp/client";
import { TEAM_NOTICE_BODY, formatAlertForWhatsApp } from "@/lib/whatsapp/alert-format";
import {
  CLEANING_SLOTS,
  GUEST_COPY,
  HELP_TOPICS,
  JOURNEY_TEMPLATES,
  LIST_BUTTON,
  NEXT_JOURNEY_TEMPLATES,
  TEMPLATE_DRAFTS,
  SOMETHING_ITEMS,
  choiceTitle,
  readGuestChoice,
  type JourneyStep,
} from "@/lib/whatsapp/guest-copy";
import { GUEST_HOLDING_REPLY, displayPhone, formatGuestForward } from "@/lib/whatsapp/guest-format";
import { guestInviteText, linkedReply } from "@/lib/whatsapp/guest-link";
import { countTemplateBlanks, journeyParams, type JourneyInputs } from "@/lib/whatsapp/guest-journey-plan";

export type PreviewButton = { id: string; title: string };

export type MessagePreview = {
  id: string;
  audience: "guest" | "team";
  title: string;
  /** When it goes out, in a few words. */
  when: string;
  /** Where its words are changed. */
  editIn: "WhatsApp Manager" | "Home details" | "Site code";
  /** For Meta templates: Meta's review status, or MISSING when the template isn't on the account. */
  templateName?: string;
  status?: string;
  header?: string;
  body: string;
  footer?: string;
  buttons?: PreviewButton[];
  list?: { button: string; rows: PreviewButton[] };
  /** For a template being reworded: the version Meta has now, which is what guests get until the new one is approved. */
  live?: MessagePreview;
};

/** The sample booking and home the previews are filled from. */
export type PreviewSample = JourneyInputs & {
  /** The guest's full name, as the site holds it. */
  guestName: string;
  /** The home's saved local tips, if any. */
  localTips?: string | null;
  inviteLink: string;
  /** Digits of a sample guest number, for the team's copy of a guest message. */
  guestPhone: string;
};

/** Puts the values into a template's {{1}}, {{2}}... blanks; a blank with no value stays as it is. */
export function fillTemplate(text: string, params: string[]): string {
  return text.replace(/\{\{\s*(\d+)\s*\}\}/g, (whole, n: string) => params[Number(n) - 1] ?? whole);
}

/** A tapped template button is read the same way a guest's tap is, so its id matches the real reply. */
function buttonId(title: string, index: number): string {
  return readGuestChoice(null, title) ?? `button_${index}`;
}

export function templatePreview(
  template: WhatsAppTemplate | undefined,
  name: string,
  params: string[],
  meta: Pick<MessagePreview, "id" | "audience" | "title" | "when">,
): MessagePreview {
  if (!template) {
    return {
      ...meta,
      editIn: "WhatsApp Manager",
      templateName: name,
      status: "MISSING",
      body: `This template (${name}) isn't on the WhatsApp account yet, so this message can't go out.`,
    };
  }
  const part = (type: string) => template.components.find((c) => c.type.toUpperCase() === type);
  const header = part("HEADER");
  const quickReplies = (part("BUTTONS")?.buttons ?? []).filter((b) => b.text);
  return {
    ...meta,
    editIn: "WhatsApp Manager",
    templateName: name,
    status: template.status,
    header: header?.format?.toUpperCase() === "TEXT" && header.text ? fillTemplate(header.text, params) : undefined,
    body: fillTemplate(part("BODY")?.text ?? "", params),
    footer: part("FOOTER")?.text || undefined,
    buttons: quickReplies.length ? quickReplies.map((b, i) => ({ id: buttonId(b.text as string, i), title: b.text as string })) : undefined,
  };
}

const JOURNEY: { step: JourneyStep; title: string; when: string }[] = [
  { step: "BOOKING_CONFIRMED", title: "Booking confirmation", when: "Once the guest's number is linked, any time before arrival day" },
  { step: "CHECKIN_DETAILS", title: "Check-in details", when: "Arrival day, from 10 AM" },
  { step: "SETTLED_IN", title: "Settled in, with the help menu", when: "Arrival day, from 4 PM" },
  { step: "CHECKOUT_REMINDER", title: "Check-out reminder", when: "The evening before check-out, from 7 PM" },
];

/** What a guest gets after tapping a button, or null for a tap with no reply of its own. */
export function previewForTap(choice: string, s: PreviewSample): MessagePreview | null {
  const base = { audience: "guest" as const, editIn: "Site code" as const };
  if (choice === "menu_cleaning") {
    return { ...base, id: "tap_cleaning", title: "After 'Request cleaning'", when: "Guest taps Request cleaning", body: GUEST_COPY.cleaningAsk(s.guestName), buttons: CLEANING_SLOTS };
  }
  if (choice.startsWith("clean_")) {
    return { ...base, id: "tap_cleaning_slot", title: "After choosing a cleaning time", when: "Guest picks a time; Priya and Aashish are told", body: GUEST_COPY.cleaningDone(choiceTitle(choice)) };
  }
  if (choice === "menu_something") {
    return { ...base, id: "tap_something", title: "After 'Need something'", when: "Guest taps Need something", body: GUEST_COPY.somethingAsk(), list: { button: LIST_BUTTON.SOMETHING, rows: SOMETHING_ITEMS } };
  }
  if (choice === "need_other") {
    return { ...base, id: "tap_something_else", title: "After 'Something else'", when: "Guest picks Something else", body: GUEST_COPY.somethingElse() };
  }
  if (choice.startsWith("need_")) {
    return { ...base, id: "tap_item", title: "After choosing an item", when: "Guest picks an item; Priya and Aashish are told", body: GUEST_COPY.somethingDone(choiceTitle(choice)) };
  }
  if (choice === "menu_help") {
    return { ...base, id: "tap_help", title: "After 'Need help'", when: "Guest taps Need help", body: GUEST_COPY.helpAsk(), list: { button: LIST_BUTTON.HELP, rows: HELP_TOPICS } };
  }
  if (choice.startsWith("help_")) {
    return {
      ...base,
      editIn: "Home details",
      id: "tap_help_topic",
      title: "After choosing a help topic",
      when: "Guest picks a topic; Priya and Aashish are told (urgent for locked out)",
      body: GUEST_COPY.helpDone(choiceTitle(choice), s.hostContact ?? null),
    };
  }
  if (choice === "menu_extend") {
    return { ...base, id: "tap_extend", title: "After 'Extend my stay'", when: "Guest taps Extend my stay; Priya and Aashish are told", body: GUEST_COPY.extend() };
  }
  if (choice === "menu_tips") {
    return { ...base, editIn: "Home details", id: "tap_tips", title: "After 'Local tips'", when: "Guest taps Local tips", body: GUEST_COPY.tips(s.localTips ?? null) };
  }
  if (choice === "menu_on_time") {
    return { ...base, id: "tap_on_time", title: "After 'I'll be out on time'", when: "Guest taps I'll be out on time", body: GUEST_COPY.onTime(s.guestName) };
  }
  if (choice === "menu_more_time") {
    return { ...base, id: "tap_more_time", title: "After 'I need more time'", when: "Guest taps I need more time; Priya and Aashish are told", body: GUEST_COPY.moreTime() };
  }
  return null;
}

/** Everything a guest can get from the number, in the order they'd get it. */
export function buildGuestPreviews(templates: WhatsAppTemplate[], s: PreviewSample): MessagePreview[] {
  const find = (name: string) => templates.find((t) => t.name === name && t.language.startsWith("en")) ?? templates.find((t) => t.name === name);
  const guest = "guest" as const;
  const site = "Site code" as const;

  const journey = JOURNEY.map(({ step, title, when }) => {
    const meta = { id: `journey_${step.toLowerCase()}`, audience: guest, title, when };
    const draft = TEMPLATE_DRAFTS[step];
    const asSent = (name: string) => {
      const t = find(name);
      if (!t) return undefined;
      const body = t.components.find((c) => c.type.toUpperCase() === "BODY")?.text ?? null;
      return templatePreview(t, name, journeyParams(step, s, countTemplateBlanks(body)), meta);
    };
    const first = asSent(JOURNEY_TEMPLATES[step]);
    const next = asSent(NEXT_JOURNEY_TEMPLATES[step]);
    // Guests get the first version until Meta approves the newer one.
    const inUse = next?.status === "APPROVED" ? undefined : first;
    if (next) return { ...next, live: inUse };
    const preview: MessagePreview = {
      ...meta,
      editIn: "WhatsApp Manager",
      templateName: NEXT_JOURNEY_TEMPLATES[step],
      status: "NEW_WORDING",
      body: fillTemplate(draft.body, journeyParams(step, s, countTemplateBlanks(draft.body))),
      footer: draft.footer,
      buttons: draft.buttons?.map((t, i) => ({ id: buttonId(t, i), title: t })),
      live: first,
    };
    return preview;
  });

  const taps = [
    "menu_cleaning",
    "clean_morning",
    "menu_something",
    "need_towels",
    "need_other",
    "menu_help",
    "help_wifi",
    "menu_extend",
    "menu_tips",
    "menu_on_time",
    "menu_more_time",
  ]
    .map((choice) => previewForTap(choice, s))
    .filter((p): p is MessagePreview => p !== null);

  return [
    {
      id: "invite",
      audience: guest,
      title: "WhatsApp invite (the host pastes it into the Airbnb or Booking.com chat)",
      when: "When the team copies it from a booking",
      editIn: site,
      body: guestInviteText({ guestName: s.guestName, link: s.inviteLink }),
    },
    {
      id: "linked",
      audience: guest,
      title: "Chat linked to the booking",
      when: "The guest's first message names their booking",
      editIn: site,
      body: linkedReply({ guestName: s.guestName, home: s.home, code: s.code }),
    },
    ...journey,
    ...taps,
    {
      id: "holding",
      audience: guest,
      title: "Reply to anyone else who writes",
      when: "Someone without a linked booking writes in (once a day)",
      editIn: site,
      body: GUEST_HOLDING_REPLY,
    },
  ];
}

/** What the team gets: the two daily messages, a booking alert and a guest's message passed on. */
export function buildTeamPreviews(args: { plan: string; morning: string; s: PreviewSample }): MessagePreview[] {
  const team = "team" as const;
  const site = "Site code" as const;
  return [
    { id: "morning", audience: team, title: "8 AM summary", when: "Every day at 8 AM, to you, Priya and Aashish (today's real bookings)", editIn: site, body: args.morning },
    {
      id: "team_notice",
      audience: team,
      title: "Update notice (when the chat has been quiet for a day)",
      when: "Outside the 24-hour window; tapping Show update brings the full message",
      editIn: "WhatsApp Manager",
      templateName: "lks_team_notice",
      body: fillTemplate(TEAM_NOTICE_BODY, ["🌙 Tomorrow's plan · Fri 26 Dec"]),
      buttons: [{ id: "show_update", title: "Show update" }],
    },
    { id: "plan", audience: team, title: "9 PM plan for tomorrow", when: "Every day at 9 PM, to Priya and Aashish (tomorrow's real bookings)", editIn: site, body: args.plan },
    {
      id: "alert_booking",
      audience: team,
      title: "New booking alert",
      when: "A booking arrives from Airbnb, Booking.com, Agoda or the site",
      editIn: site,
      body: formatAlertForWhatsApp({
        title: "New Airbnb booking",
        body: `${args.s.guestName} booked ${args.s.home} · ${args.s.code} (from a parsed email - please verify).`,
        absoluteLink: `https://www.limekraftstays.com/admin/reservations?code=${args.s.code}`,
      }),
    },
    {
      id: "guest_forward",
      audience: team,
      title: "A guest's message passed on",
      when: "Someone writes to the number",
      editIn: site,
      body: formatGuestForward({
        phone: args.s.guestPhone,
        name: args.s.guestName,
        text: "Hi, what time can we check in tomorrow?",
        type: "text",
        booking: `${args.s.code}, ${args.s.home}, ${args.s.arrives} to ${args.s.leaves}`,
        replyNote: null,
      }),
    },
    {
      id: "guest_request",
      audience: team,
      title: "A guest's request from the help menu",
      when: "A guest asks for cleaning, an item, help, more nights or a later check-out",
      editIn: site,
      body: [
        "🛎️ *Cleaning requested*",
        "",
        `👤 ${args.s.guestName} · ${displayPhone(args.s.guestPhone)}`,
        `🏠 ${args.s.home} · ${args.s.code}`,
        "📝 Today, 10 AM to 12 PM.",
        "",
        "_Please follow up with the guest from your own phone._",
      ].join("\n"),
    },
  ];
}

/** The line above each preview when it's sent to WhatsApp, so the reader knows what they're looking at. */
export function previewLabel(p: MessagePreview, index: number, total: number): string {
  const status = p.status ? ` · ${statusWords(p.status)}` : "";
  return `_Preview ${index} of ${total}: ${p.title}${status}. Sent: ${p.when}._`;
}

export function statusWords(status: string): string {
  switch (status.toUpperCase()) {
    case "APPROVED":
      return "approved by Meta";
    case "PENDING":
    case "IN_APPEAL":
      return "in Meta's review";
    case "REJECTED":
      return "rejected by Meta";
    case "PAUSED":
      return "paused by Meta";
    case "MISSING":
      return "not on the account";
    case "NEW_WORDING":
      return "new wording, not yet with Meta";
    default:
      return status.toLowerCase();
  }
}
