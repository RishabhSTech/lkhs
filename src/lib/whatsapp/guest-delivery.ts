import { db } from "@/lib/db";
import { shortHomeName } from "@/lib/whatsapp/digest-format";
import { getDigestMembers } from "@/lib/whatsapp/digest";
import { formatUndeliveredAlert } from "@/lib/whatsapp/guest-format";
import { firstName } from "@/lib/whatsapp/guest-link";
import { maskPhone, normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";
import { sendToTeamMember } from "@/lib/whatsapp/team";
import type { JourneyStep } from "@/lib/whatsapp/guest-copy";

/** How far each delivery state has got, so a late "delivered" never undoes "read". */
const RANK: Record<string, number> = { SENDING: 0, FAILED: 0, SENT: 1, DELIVERED: 2, READ: 3, UNDELIVERED: 3 };

const WEBHOOK_STATUS: Record<string, string> = { sent: "SENT", delivered: "DELIVERED", read: "READ", failed: "UNDELIVERED" };

/**
 * Records Meta's delivery update on a guest's automatic message. Only the
 * status and Meta's reason are kept, never the message. When a message
 * couldn't be delivered, the 9 PM plan's people are told on WhatsApp so they
 * can reach the guest themselves. False when the update isn't for one.
 */
export async function recordJourneyDelivery(update: { waMessageId: string; status: string; error?: string }): Promise<boolean> {
  const status = WEBHOOK_STATUS[update.status];
  if (!status) return false;
  const row = await db.guestJourneyMessage.findUnique({
    where: { waMessageId: update.waMessageId },
    select: { id: true, step: true, status: true, reservationId: true },
  });
  if (!row) return false;
  if (row.status === "UNDELIVERED") return true;
  if (status !== "UNDELIVERED" && (RANK[status] ?? 0) <= (RANK[row.status] ?? 0)) return true;

  await db.guestJourneyMessage.update({
    where: { id: row.id },
    data: { status, ...(update.error ? { error: update.error.slice(0, 300) } : {}) },
  });
  if (status !== "UNDELIVERED") return true;

  const booking = await db.reservation.findUnique({
    where: { id: row.reservationId },
    select: { code: true, guest: { select: { name: true, phone: true } }, property: { select: { name: true } } },
  });
  if (!booking) return true;
  const phone = normalizeWhatsAppPhone(booking.guest.phone);
  console.warn(`[whatsapp] ${row.step} for ${booking.code} not delivered to ${phone ? maskPhone(phone) : "?"}: ${update.error ?? "no reason given"}`);
  const text = formatUndeliveredAlert({
    guestName: firstName(booking.guest.name),
    phone: phone ?? booking.guest.phone ?? "",
    code: booking.code,
    home: shortHomeName(booking.property.name),
    step: row.step as JourneyStep,
    reason: update.error,
  });
  for (const member of await getDigestMembers()) {
    await sendToTeamMember(member, text).catch(() => console.error(`[whatsapp] undelivered alert to ${maskPhone(member.phone)} failed`));
  }
  return true;
}
