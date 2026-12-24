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

export type JourneyStep = keyof typeof JOURNEY_TEMPLATES;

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

const FOOTER = "Lime Kraft Stays · Your home away from home";

export const TEMPLATE_DRAFTS: Record<JourneyStep, TemplateDraft> = {
  BOOKING_CONFIRMED: {
    body: [
      "Hi {{1}}! 🎉 Your stay at {{2}} is confirmed, and the whole Lime Kraft Stays team can't wait to welcome you.",
      "",
      "📅 Arriving: {{3}}, check-in from 2 PM",
      "📅 Leaving: {{4}}",
      "👥 Guests: {{5}}",
      "🔖 Booking reference: {{6}}",
      "🕙 Check-out time: {{7}}",
      "",
      "On the morning you arrive, we'll send your directions, Wi-Fi and entry details right here. If there's anything we can arrange before then, just reply to this message. We're always happy to help! 😊",
    ].join("\n"),
    footer: FOOTER,
  },
  CHECKIN_DETAILS: {
    body: [
      "Welcome, {{1}}! 🏡 Today's the day, and {{2}} is getting ready for you.",
      "",
      "Here's everything you need for a smooth arrival:",
      "",
      "📍 Location: {{3}}",
      "🕑 Check-in: from 2 PM",
      "📶 Wi-Fi name: {{4}}",
      "🔐 Wi-Fi password: {{5}}",
      "🔑 House code: {{6}}",
      "🤝 Your host: {{7}}",
      "💡 Good to know: {{8}}",
      "",
      "Need a hand finding us, or anything else at all? Message us here any time and we'll take care of it right away. Have a wonderful stay! ✨",
    ].join("\n"),
    footer: FOOTER,
  },
  SETTLED_IN: {
    body: [
      "Hi {{1}}, welcome home! 🌿 We hope you're settling in beautifully at {{2}}.",
      "",
      "Whatever you need during your stay, we're just a tap away. Choose an option below and our team will take care of it for you. 💚",
    ].join("\n"),
    footer: FOOTER,
    buttons: [MENU.CLEANING, MENU.SOMETHING, MENU.HELP, MENU.EXTEND, MENU.TIPS],
  },
  CHECKOUT_REMINDER: {
    body: [
      "Hi {{1}}! 🌅 We hope {{2}} has been everything you wished for.",
      "",
      "Just a gentle reminder that check-out is tomorrow by {{3}}. Will you be leaving on time, or would you like a little extra time? Tap below and we'll do our very best to help. 🙏",
    ].join("\n"),
    footer: FOOTER,
    buttons: [MENU.ON_TIME, MENU.MORE_TIME],
  },
};

/** Words for buttons and lists sent inside a guest's open chat. */
export const LIST_BUTTON = {
  SOMETHING: "Choose an item",
  HELP: "Choose a topic",
} as const;
