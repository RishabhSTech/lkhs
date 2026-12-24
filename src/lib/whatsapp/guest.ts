import { db } from "@/lib/db";
import { alertTeam } from "@/lib/notifications/alert";
import { sendWhatsAppText } from "@/lib/whatsapp/client";
import { indiaToday } from "@/lib/whatsapp/assistant-helpers";
import { shortHomeName } from "@/lib/whatsapp/digest-format";
import { findBookingCode, linkedReply } from "@/lib/whatsapp/guest-link";
import { readGuestChoice } from "@/lib/whatsapp/guest-copy";
import { handleGuestChoice } from "@/lib/whatsapp/guest-flow";
import { parseISODate } from "@/lib/dates";
import { getDigestMembers } from "@/lib/whatsapp/digest";
import { GUEST_HOLDING_REPLY, displayPhone, formatGuestForward, shouldSendHoldingReply } from "@/lib/whatsapp/guest-format";
import { maskPhone, normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";
import { sendToTeamMember } from "@/lib/whatsapp/team";

/**
 * A message from someone who isn't on the team. The bot never answers it
 * with the assistant: it sends one fixed holding reply a day, keeps the
 * message in the admin's Messages, and passes it to the 9 PM plan's people.
 */
export async function handleGuestMessage(message: {
  phone: string;
  text: string | null;
  type: string;
  profileName?: string;
  replyId?: string;
}): Promise<void> {
  const { phone, text, type, profileName, replyId } = message;
  const name = profileName ?? null;

  const link = await linkBooking(phone, text);

  await db.message.create({
    data: {
      reservationId: link?.reservationId ?? null,
      guestId: link?.guestId ?? null,
      channel: "WHATSAPP",
      direction: "INBOUND",
      subject: `WhatsApp from ${name ? `${name}, ` : ""}${displayPhone(phone)}`,
      body: text ?? `[${type}]`,
      status: "DELIVERED",
    },
  });

  // A guest with a current booking tapping one of the bot's buttons gets its own answer.
  if (link && link.result !== "other") {
    const choice = readGuestChoice(replyId, text);
    if (choice) {
      const handled = await handleGuestChoice(phone, {
        reservationId: link.reservationId,
        code: link.code,
        home: link.home,
        guestName: link.guestName,
        propertyId: link.propertyId,
      }, choice);
      if (handled) return;
    }
  }

  let replyNote: string | null = null;

  if (link && (link.result === "saved" || link.result === "same")) {
    // They named their booking: tell them the chat is linked, in place of the holding reply.
    await sendGuestReply(phone, linkedReply({ guestName: link.guestName, home: link.home, code: link.code }));
    replyNote = "They got an automatic reply that this chat is linked to their booking.";
  } else {
    const lastReply = await db.whatsAppMessage.findFirst({
      where: { phone, direction: "OUTBOUND", kind: "GUEST_REPLY" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (shouldSendHoldingReply(lastReply?.createdAt ?? null)) await sendGuestReply(phone, GUEST_HOLDING_REPLY);
  }

  const forward = formatGuestForward({ phone, name, text, type, booking: link?.summary ?? null, replyNote });
  for (const member of await getDigestMembers()) {
    await sendToTeamMember(member, forward).catch((error) =>
      console.error(`[whatsapp] passing a guest message to ${maskPhone(member.phone)} failed`, error),
    );
  }

  await alertTeam({
    type: "CHAT_INQUIRY",
    title: "WhatsApp message from a guest",
    body: `${name ? `${name} - ` : ""}${(text ?? `[${type}]`).slice(0, 120)}`,
    severity: "WARNING",
    link: "/admin/messages",
    details: [`From: ${displayPhone(phone)}`, ...(link ? [`Booking: ${link.summary}`] : [])],
  }).catch((error) => console.error("[whatsapp] guest alert failed", error));
}

/** Guests wrote first, so plain text is allowed inside their 24 hours. */
async function sendGuestReply(phone: string, body: string) {
  const result = await sendWhatsAppText(phone, body);
  await db.whatsAppMessage.create({
    data: {
      waMessageId: result.waMessageId ?? null,
      phone,
      direction: "OUTBOUND",
      kind: "GUEST_REPLY",
      body,
      status: result.status,
      error: result.error ?? null,
    },
  });
  if (result.status === "FAILED") console.error(`[whatsapp] reply to guest ${maskPhone(phone)} failed: ${result.error}`);
}

type BookingLink = {
  reservationId: string;
  propertyId: string;
  guestId: string;
  code: string;
  home: string;
  guestName: string;
  /** saved: the number was added to the booking now; same: it was already there; other: the booking has another number; known: found by number alone. */
  result: "saved" | "same" | "other" | "known";
  summary: string;
};

const LIVE = ["PENDING", "CONFIRMED", "COMPLETED"] as ("PENDING" | "CONFIRMED" | "COMPLETED")[];

/**
 * Ties a guest's WhatsApp number to a current or upcoming booking: by the
 * booking code in their message (saving the number when the booking has
 * none), or else by a number already saved on a booking. Never replaces a
 * number someone typed in.
 */
async function linkBooking(phone: string, text: string | null): Promise<BookingLink | null> {
  const today = parseISODate(indiaToday());
  const code = findBookingCode(text);
  if (code) {
    const r = await db.reservation.findUnique({
      where: { code },
      select: {
        id: true,
        code: true,
        status: true,
        propertyId: true,
        checkOut: true,
        guest: { select: { id: true, name: true, phone: true } },
        property: { select: { name: true } },
      },
    });
    if (r && LIVE.includes(r.status as (typeof LIVE)[number]) && r.checkOut >= today) {
      const home = shortHomeName(r.property.name);
      const saved = normalizeWhatsAppPhone(r.guest.phone);
      if (!saved) {
        await db.guest.update({ where: { id: r.guest.id }, data: { phone: `+${phone}` } });
        return { reservationId: r.id, propertyId: r.propertyId, guestId: r.guest.id, code: r.code, home, guestName: r.guest.name, result: "saved", summary: `${r.code}, ${home} (number now saved on the booking)` };
      }
      if (saved === phone) {
        return { reservationId: r.id, propertyId: r.propertyId, guestId: r.guest.id, code: r.code, home, guestName: r.guest.name, result: "same", summary: `${r.code}, ${home}` };
      }
      return {
        reservationId: r.id,
        propertyId: r.propertyId,
        guestId: r.guest.id,
        code: r.code,
        home,
        guestName: r.guest.name,
        result: "other",
        summary: `${r.code}, ${home} (the booking has a different number saved, so this one wasn't added)`,
      };
    }
  }

  const upcoming = await db.reservation.findMany({
    where: { status: { in: LIVE }, checkOut: { gte: today }, guest: { phone: { not: null } } },
    select: { id: true, code: true, propertyId: true, guest: { select: { id: true, name: true, phone: true } }, property: { select: { name: true } } },
    orderBy: { checkIn: "asc" },
  });
  const match = upcoming.find((r) => normalizeWhatsAppPhone(r.guest.phone) === phone);
  if (!match) return null;
  const home = shortHomeName(match.property.name);
  return { reservationId: match.id, propertyId: match.propertyId, guestId: match.guest.id, code: match.code, home, guestName: match.guest.name, result: "known", summary: `${match.code}, ${home}` };
}
