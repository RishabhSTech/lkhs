/**
 * Everything the Lime Kraft Stays number says to guests, in one place, so
 * the tone stays the same: warm, polite and welcoming. The four journey
 * messages are Meta templates; their words live in WhatsApp Manager and
 * only the names and the blanks are here.
 */
import { firstName } from "@/lib/whatsapp/guest-link";

export const JOURNEY_TEMPLATES = {
  BOOKING_CONFIRMED: "lks_booking_confirmed",
  CHECKIN_DETAILS: "lks_checkin_details",
  SETTLED_IN: "lks_settled_in",
  CHECKOUT_REMINDER: "lks_checkout_reminder",
} as const;

/**
 * The same four messages with the newer wording (TEMPLATE_DRAFTS), submitted
 * to Meta as new templates because a template under review can't be edited.
 * The bot sends one of these once Meta approves it, and the first version
 * until then.
 */
export const NEXT_JOURNEY_TEMPLATES: Record<keyof typeof JOURNEY_TEMPLATES, string> = {
  BOOKING_CONFIRMED: "lks_booking_confirmed_v2",
  CHECKIN_DETAILS: "lks_checkin_details_v2",
  SETTLED_IN: "lks_settled_in_v2",
  CHECKOUT_REMINDER: "lks_checkout_reminder_v2",
};

export type JourneyStep = keyof typeof JOURNEY_TEMPLATES;

/**
 * The check-out reminder for the morning of check-out day, for a booking that
 * missed the evening before (made late, or linked to a number late). The
 * evening templates say "tomorrow", so this one says "today". Until Meta
 * approves it, nothing goes out on check-out day.
 */
export const CHECKOUT_TODAY_TEMPLATE = "lks_checkout_today";

/** Buttons on the settled-in message and the check-out reminder, as guests see them. */
export const MENU = {
  CLEANING: "Request cleaning",
  SOMETHING: "Need something",
  HELP: "Need help",
  EXTEND: "Extend my stay",
  TIPS: "Local tips",
  ON_TIME: "I'll be out on time",
  MORE_TIME: "I need more time",
} as const;

export type GuestChoice = { id: string; title: string; description?: string };

export const CLEANING_SLOTS: GuestChoice[] = [
  { id: "clean_morning", title: "10 AM to 12 PM" },
  { id: "clean_afternoon", title: "12 PM to 3 PM" },
  { id: "clean_evening", title: "4 PM to 6 PM" },
];

export const SOMETHING_ITEMS: GuestChoice[] = [
  { id: "need_towels", title: "Fresh towels" },
  { id: "need_toiletries", title: "Toiletries" },
  { id: "need_water", title: "Drinking water" },
  { id: "need_bedding", title: "Extra bedding" },
  { id: "need_kitchen", title: "Kitchen items" },
  { id: "need_other", title: "Something else" },
];

export const HELP_TOPICS: GuestChoice[] = [
  { id: "help_wifi", title: "Wi-Fi" },
  { id: "help_power", title: "Power or water" },
  { id: "help_ac", title: "AC or geyser" },
  { id: "help_appliance", title: "An appliance" },
  { id: "help_locked", title: "Locked out" },
  { id: "help_urgent", title: "Something urgent" },
];

const EVERY_CHOICE = [...CLEANING_SLOTS, ...SOMETHING_ITEMS, ...HELP_TOPICS];

/** What a guest's tap or reply means, from the button's id or, failing that, its words. */
export function readGuestChoice(replyId: string | null | undefined, text: string | null | undefined): string | null {
  if (replyId && EVERY_CHOICE.some((c) => c.id === replyId)) return replyId;
  const words = (text ?? "").trim().toLowerCase();
  if (!words) return null;
  for (const [key, label] of Object.entries(MENU)) {
    if (label.toLowerCase() === words) return `menu_${key.toLowerCase()}`;
  }
  const match = EVERY_CHOICE.find((c) => c.title.toLowerCase() === words);
  return match?.id ?? null;
}

export function choiceTitle(id: string): string {
  return EVERY_CHOICE.find((c) => c.id === id)?.title ?? id;
}

export const GUEST_COPY = {
  cleaningAsk: (name: string) =>
    `Of course, ${firstName(name)}! 🧹 We'd be happy to freshen things up for you. Which time suits you best today?`,
  cleaningDone: (slot: string) =>
    `Perfect, it's all set! ✅ We've booked cleaning for ${slot} today, and our housekeeping team will be with you then. Thank you for letting us know. 😊`,
  somethingAsk: () => "We'd love to help! 🛍️ What can we bring you?",
  somethingDone: (item: string) =>
    `Done! ✅ We've asked your host to bring ${item.toLowerCase()}, and they'll be with you shortly. 😊`,
  somethingElse: () =>
    "Of course! ✍️ Just type what you need here, and we'll pass it straight to your host.",
  helpAsk: () => "We're so sorry for the trouble! 🙏 Tell us what's wrong, and we'll sort it out as quickly as we can.",
  helpDone: (topic: string, hostContact: string | null) =>
    `Thank you for letting us know about the ${/^(Wi-Fi|AC)/.test(topic) ? topic : topic.toLowerCase()}. 🛠️ Your host has been told and will get in touch with you very shortly.${
      hostContact ? ` If it's urgent, please call them directly: ${hostContact} 📞` : ""
    }`,
  extend: () =>
    "We'd love to have you stay longer! 🥰 We've asked your host to check availability and the price for extra nights, and they'll get back to you shortly.",
  tips: (tips: string | null) =>
    tips
      ? `Here are a few local favourites from our team 🗺️\n\n${tips}\n\nEnjoy exploring! ✨`
      : "Our host would love to share some local favourites with you! 🗺️ We've let them know, and they'll message you shortly.",
  onTime: (name: string) =>
    `Thank you, ${firstName(name)}! 🙏 It's been a real pleasure hosting you. Wishing you a safe and comfortable journey home, and we hope to welcome you back to Lime Kraft Stays very soon. 💚`,
  moreTime: () =>
    "Thanks for letting us know! ⏰ We've asked your host about a later check-out, and they'll confirm with you shortly.",
};

/**
 * The words the four journey templates should have in WhatsApp Manager. Meta
 * holds the live words; these are what gets submitted next, and the preview
 * page shows them beside what Meta has now. Blanks ({{1}}...) appear in
 * order. Buttons stay plain words so a tap still matches its reply.
 */
export type TemplateDraft = { body: string; footer?: string; buttons?: string[] };

const SIGN_OFF = ["Warm regards,", "Team Lime Kraft Stays"];

export const TEMPLATE_DRAFTS: Record<JourneyStep, TemplateDraft> = {
  BOOKING_CONFIRMED: {
    body: [
      "Hi {{1}} 👋",
      "",
      "Greetings from *Lime Kraft Stays*! 🎉 Your stay at *{{2}}* is confirmed, and we're so excited to host you.",
      "",
      "Here are your booking details:",
      "",
      "📅 *Check-in:* {{3}}, from 2 PM",
      "📅 *Check-out:* {{4}}",
      "👥 *Guests:* {{5}}",
      "🔖 *Booking reference:* {{6}}",
      "🕚 *Check-out time:* {{7}}",
      "",
      "On the morning you arrive, we'll send your check-in details right here: directions, Wi-Fi and how to get in. 🏡",
      "",
      "If there's anything we can arrange before then, just reply to this message. We're always happy to help! 😊",
      "",
      ...SIGN_OFF,
    ].join("\n"),
  },
  CHECKIN_DETAILS: {
    body: [
      "Hi {{1}} 👋",
      "",
      "Greetings from *Lime Kraft Stays*! We're excited to host you at *{{2}}* and look forward to making your stay comfortable and memorable. 😊",
      "",
      "Here are your check-in details:",
      "",
      "🕑 *Check-in:* 2 PM",
      "🕚 *Check-out:* {{3}}",
      "📍 *Location:* {{4}}",
      "",
      "🔑 *How to check in*",
      "{{5}}",
      "🚪 {{6}}",
      "",
      "📞 *Your hosts*",
      "{{7}}",
      "",
      "🛜 *Wi-Fi*",
      "Network: {{8}}",
      "🔐 {{9}}",
      "",
      "*A few things to keep in mind* 🏡",
      "• Kindly keep noise low, especially after 10 PM.",
      "• Please treat the home with care and keep it clean, just like your own.",
      "• Unauthorised visitors aren't permitted.",
      "• {{10}}",
      "",
      "If you need anything during your stay, message us here any time. 💬",
      "",
      "Welcome home! ❤️",
      "",
      ...SIGN_OFF,
    ].join("\n"),
  },
  SETTLED_IN: {
    body: [
      "Hi {{1}} 👋",
      "",
      "We hope you're settling in beautifully at *{{2}}*! 😊",
      "",
      "Our housekeeping team has prepared the home for your arrival. If anything doesn't feel quite right, or any area needs a little extra attention, just let us know and we'll send our team right away. Your comfort matters to us. 💚",
      "",
      "Need something during your stay? Tap an option below. 👇",
      "",
      "Thank you for choosing Lime Kraft Stays! ❤️",
      "",
      ...SIGN_OFF,
    ].join("\n"),
    buttons: [MENU.CLEANING, MENU.SOMETHING, MENU.HELP, MENU.EXTEND, MENU.TIPS],
  },
  CHECKOUT_REMINDER: {
    body: [
      "Hi {{1}}! 😊",
      "",
      "We hope you're having a wonderful stay at *{{2}}*.",
      "",
      "This is a gentle reminder that check-out is *tomorrow by {{3}}*.",
      "",
      "Before you leave, we kindly request you to:",
      "• Switch off all lights and ACs",
      "• Collect all your personal belongings",
      "• Return the keys as your host explained",
      "• Make sure the main door is properly locked",
      "",
      "Will you be leaving on time, or would you like a little extra time? Tap below and we'll do our best to help. 🙏",
      "",
      "Thank you for choosing Lime Kraft Stays. We hope to host you again soon! ❤️",
      "",
      ...SIGN_OFF,
    ].join("\n"),
    buttons: [MENU.ON_TIME, MENU.MORE_TIME],
  },
};

/** The words for CHECKOUT_TODAY_TEMPLATE, to submit in WhatsApp Manager. Same blanks and buttons as the evening reminder. */
export const CHECKOUT_TODAY_DRAFT: TemplateDraft = {
  ...TEMPLATE_DRAFTS.CHECKOUT_REMINDER,
  body: TEMPLATE_DRAFTS.CHECKOUT_REMINDER.body.replace("check-out is *tomorrow by {{3}}*", "check-out is *today by {{3}}*"),
};

/** Words for buttons and lists sent inside a guest's open chat. */
export const LIST_BUTTON = {
  SOMETHING: "Choose an item",
  HELP: "Choose a topic",
} as const;
