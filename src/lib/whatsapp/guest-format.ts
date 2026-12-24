/**
 * Words for guests who message the Lime Kraft Stays team number. The number
 * used to be the business's own WhatsApp, so guests still write to it; the
 * team bot doesn't answer them itself, it replies once to say a person will
 * follow up and passes the message on to the team.
 */
export const GUEST_HOLDING_REPLY =
  "Thank you for reaching out to Lime Kraft Stays! 🌿 A member of our team has your message and will get back to you very shortly. We look forward to helping you. 😊";

/** One holding reply per guest per day, so a guest who sends several lines gets it once. */
export const GUEST_REPLY_GAP_MS = 24 * 60 * 60 * 1000;

export function shouldSendHoldingReply(lastReplyAt: Date | null, now = new Date()): boolean {
  return !lastReplyAt || now.getTime() - lastReplyAt.getTime() >= GUEST_REPLY_GAP_MS;
}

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
  const who = args.name ? `${args.name}, ${displayPhone(args.phone)}` : displayPhone(args.phone);
  const what = args.text ? `"${args.text.trim()}"` : `[sent a ${args.type === "unsupported" ? "message the bot can't read" : args.type}]`;
  return [
    "💬 *Guest message on the Lime Kraft Stays number*",
    `From: ${who}`,
    ...(args.booking ? [`Booking: ${args.booking}`] : []),
    "",
    what,
    "",
    `${args.replyNote ?? "They got an automatic reply that the team will get back to them."} Please call or message them from your own phone.`,
  ].join("\n");
}
