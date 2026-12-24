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
    `Of course, ${firstName(name)}! We'd be happy to arrange cleaning for you. Which time suits you best today?`,
  cleaningDone: (slot: string) =>
    `Wonderful, we've noted cleaning for ${slot}. Our housekeeping team will be with you then. Thank you for letting us know!`,
  somethingAsk: () => "We're happy to help! What can we bring you?",
  somethingDone: (item: string) =>
    `Thank you! We've let your host know you'd like ${item.toLowerCase()}, and they'll bring it over shortly.`,
  somethingElse: () =>
    "Of course! Please type what you need here, and we'll pass it straight to your host.",
  helpAsk: () => "We're sorry for the trouble. What can we help you with?",
  helpDone: (topic: string, hostContact: string | null) =>
    `Thank you for letting us know about the ${topic.toLowerCase()}. We've told your host, and they'll get in touch with you very shortly.${
      hostContact ? ` If it's urgent, please call them directly: ${hostContact}.` : ""
    }`,
  extend: () =>
    "We'd love to have you stay longer! We've asked your host to check availability and the price for extra nights, and they'll get back to you shortly.",
  tips: (tips: string | null) =>
    tips
      ? `Here are a few favourites from our team:\n\n${tips}\n\nEnjoy exploring!`
      : "Our host would love to share some local favourites with you. We've let them know, and they'll message you shortly.",
  onTime: (name: string) =>
    `Thank you, ${firstName(name)}! It's been a pleasure hosting you. We wish you a safe and comfortable journey, and we hope to welcome you back soon.`,
  moreTime: () =>
    "Thank you for letting us know! We've asked your host about a later check-out, and they'll confirm with you shortly.",
};

/** Words for buttons and lists sent inside a guest's open chat. */
export const LIST_BUTTON = {
  SOMETHING: "Choose an item",
  HELP: "Choose a topic",
} as const;
