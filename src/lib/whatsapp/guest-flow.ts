import { db } from "@/lib/db";
import { toISODate } from "@/lib/dates";
import { alertTeam } from "@/lib/notifications/alert";
import { sendWhatsAppButtons, sendWhatsAppList, sendWhatsAppText, type WhatsAppSendResult } from "@/lib/whatsapp/client";
import { getDigestMembers } from "@/lib/whatsapp/digest";
import { dayLabel } from "@/lib/whatsapp/digest-format";
import {
  CLEANING_SLOTS,
  GUEST_COPY,
  HELP_TOPICS,
  LIST_BUTTON,
  SOMETHING_ITEMS,
  choiceTitle,
} from "@/lib/whatsapp/guest-copy";
import { displayPhone } from "@/lib/whatsapp/guest-format";
import { maskPhone } from "@/lib/whatsapp/phone";
import { sendToTeamMember } from "@/lib/whatsapp/team";

export type GuestBooking = { reservationId: string; code: string; home: string; guestName: string; propertyId: string };

async function record(phone: string, body: string, result: WhatsAppSendResult) {
  if (result.status === "LOGGED") return;
  await db.whatsAppMessage.create({
    data: { waMessageId: result.waMessageId ?? null, phone, direction: "OUTBOUND", kind: "GUEST_REPLY", body, status: result.status, error: result.error ?? null },
  });
  if (result.status === "FAILED") console.error(`[whatsapp] reply to guest ${maskPhone(phone)} failed: ${result.error}`);
}

async function say(phone: string, body: string) {
  await record(phone, body, await sendWhatsAppText(phone, body));
}

/** Tells the 9 PM plan's people on WhatsApp and the site's alerts. */
async function tellHost(booking: GuestBooking, phone: string, headline: string, detail: string, urgent = false) {
  const text = [
    `🛎️ *${headline}*`,
    `${booking.guestName} at ${booking.home} (${booking.code}), ${displayPhone(phone)}`,
    detail,
    "",
    "Please follow up with the guest from your own phone.",
  ]
    .filter(Boolean)
    .join("\n");
  for (const member of await getDigestMembers()) {
    await sendToTeamMember(member, text).catch((error) => console.error("[whatsapp] guest request alert failed", error));
  }
  await alertTeam({
    type: "CHAT_INQUIRY",
    title: headline,
    body: `${booking.guestName} at ${booking.home}: ${detail}`.slice(0, 200),
    severity: urgent ? "CRITICAL" : "WARNING",
    link: "/admin/messages",
    details: [`Booking: ${booking.code}`, `Guest: ${displayPhone(phone)}`],
  }).catch((error) => console.error("[whatsapp] guest request site alert failed", error));
}

async function saved(propertyId: string, kind: "HOST_CONTACT" | "LOCAL_TIPS"): Promise<string | null> {
  const row = await db.propertyGuestMessage.findUnique({ where: { propertyId_kind: { propertyId, kind } }, select: { body: true } });
  return row?.body?.trim() || null;
}

/**
 * Answers a guest's tap on the settled-in menu, the check-out reminder, or
 * one of the follow-up buttons and lists, and tells the host. Returns false
 * when the message isn't one of those, so the caller handles it as usual.
 */
export async function handleGuestChoice(phone: string, booking: GuestBooking, choice: string): Promise<boolean> {
  if (choice === "menu_cleaning") {
    const body = GUEST_COPY.cleaningAsk(booking.guestName);
    await record(phone, body, await sendWhatsAppButtons(phone, body, CLEANING_SLOTS));
    return true;
  }
  if (choice.startsWith("clean_")) {
    const slot = choiceTitle(choice);
    await say(phone, GUEST_COPY.cleaningDone(slot));
    await tellHost(booking, phone, "Cleaning requested", `Today, ${slot}.`);
    return true;
  }
  if (choice === "menu_something") {
    const body = GUEST_COPY.somethingAsk();
    await record(phone, body, await sendWhatsAppList(phone, body, LIST_BUTTON.SOMETHING, SOMETHING_ITEMS));
    return true;
  }
  if (choice === "need_other") {
    await say(phone, GUEST_COPY.somethingElse());
    return true;
  }
  if (choice.startsWith("need_")) {
    const item = choiceTitle(choice);
    await say(phone, GUEST_COPY.somethingDone(item));
    await tellHost(booking, phone, "Guest needs something", item);
    return true;
  }
  if (choice === "menu_help") {
    const body = GUEST_COPY.helpAsk();
    await record(phone, body, await sendWhatsAppList(phone, body, LIST_BUTTON.HELP, HELP_TOPICS));
    return true;
  }
  if (choice.startsWith("help_")) {
    const topic = choiceTitle(choice);
    await say(phone, GUEST_COPY.helpDone(topic, await saved(booking.propertyId, "HOST_CONTACT")));
    await tellHost(booking, phone, "Guest needs help", topic, choice === "help_urgent" || choice === "help_locked");
    return true;
  }
  if (choice === "menu_extend") {
    await say(phone, GUEST_COPY.extend());
    await tellHost(booking, phone, "Guest wants to extend their stay", "Please check availability and the price, then reply to them.");
    return true;
  }
  if (choice === "menu_tips") {
    const tips = await saved(booking.propertyId, "LOCAL_TIPS");
    await say(phone, GUEST_COPY.tips(tips));
    if (!tips) await tellHost(booking, phone, "Guest asked for local tips", "No tips are saved for this home yet, so please send a few.");
    return true;
  }
  if (choice === "menu_on_time") {
    await say(phone, GUEST_COPY.onTime(booking.guestName));
    return true;
  }
  if (choice === "menu_more_time") {
    await say(phone, GUEST_COPY.moreTime());
    await tellHost(booking, phone, "Guest asked for a later check-out", await nextArrivalNote(booking));
    return true;
  }
  return false;
}

/** Whether another guest arrives at the same home on this booking's check-out day. */
async function nextArrivalNote(booking: GuestBooking): Promise<string> {
  const r = await db.reservation.findUnique({ where: { id: booking.reservationId }, select: { checkOut: true } });
  if (!r) return "";
  const next = await db.reservation.findFirst({
    where: { propertyId: booking.propertyId, checkIn: r.checkOut, status: { in: ["PENDING", "CONFIRMED"] } },
    select: { code: true, guest: { select: { name: true } } },
  });
  const day = dayLabel(toISODate(r.checkOut));
  return next
    ? `Another guest (${next.guest.name}, ${next.code}) arrives on ${day}, so a late check-out may not be possible.`
    : `Nobody else arrives at this home on ${day}.`;
}

