import type { JourneyStep } from "@/lib/whatsapp/guest-copy";
/**
 * Words for guests who message the Lime Kraft Stays team number. The number
 * used to be the business's own WhatsApp, so guests still write to it; the
 * team bot doesn't answer them itself, it replies once to say a person will
 * follow up and passes the message on to the team.
 */
export const GUEST_HOLDING_REPLY =
  "Thank you for reaching out to Lime Kraft Stays! 🌿 A member of our team has your message and will get back to you very shortly. We look forward to helping you. 😊";

/** International digits (919876543210) as +91 98765 43210 for Indian numbers, +digits otherwise. */
export function displayPhone(digits: string): string {
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
}

/** The message the team gets on WhatsApp for one guest message. */
export function formatGuestForward(args: {
  phone: string;
  name?: string | null;
  text: string | null;
  type: string;
  /** The booking this number belongs to, if the site knows it. */
  booking?: string | null;
  /** What the guest was told automatically; the holding reply when left out. */
  replyNote?: string | null;
}): string {
  const what = args.text ? `"${args.text.trim()}"` : `[sent a ${args.type === "unsupported" ? "message the bot can't read" : args.type}]`;
  return [
    "💬 *Guest message*",
    "",
    `👤 ${args.name ? `${args.name} · ` : ""}${displayPhone(args.phone)}`,
    ...(args.booking ? [`🏠 ${args.booking}`] : []),
    "",
    what,
    "",
    `_${args.replyNote ?? "They got an automatic reply that the team will get back to them."} Please call or message them from your own phone._`,
  ].join("\n");
}

const STEP_NAMES: Record<JourneyStep, string> = {
  BOOKING_CONFIRMED: "booking confirmation",
  CHECKIN_DETAILS: "check-in details",
  SETTLED_IN: "settled-in menu",
  CHECKOUT_REMINDER: "check-out reminder",
};

/** Meta's delivery failure codes, in plain words. */
export function undeliveredReason(error?: string): string {
  const code = Number(error?.match(/^\d+/)?.[0]);
  if (code === 131026) return "WhatsApp couldn't deliver it to this number. It may not be on WhatsApp, or the number may be wrong.";
  if (code === 131049) return "WhatsApp held it back to limit how many business messages this number gets.";
  if (code === 131050) return "The guest has stopped business messages on WhatsApp.";
  if (code === 131042) return "There's a problem with the WhatsApp account's payment method.";
  return "WhatsApp didn't say why.";
}

/** The team's alert when a guest's automatic message didn't arrive. */
export function formatUndeliveredAlert(args: {
  guestName: string;
  phone: string;
  code: string;
  home: string;
  step: JourneyStep;
  reason?: string;
}): string {
  const digits = args.phone.replace(/\D/g, "");
  return [
    "⚠️ *Guest message didn't arrive*",
    "",
    `👤 ${args.guestName} · ${digits ? displayPhone(digits) : "no number"}`,
    `🏠 ${args.code}, ${args.home}`,
    "",
    `The ${STEP_NAMES[args.step] ?? "automatic message"} didn't reach them. ${undeliveredReason(args.reason)}`,
    "",
    "_Please check the number on the booking and message or call them from your own phone._",
  ].join("\n");
}
