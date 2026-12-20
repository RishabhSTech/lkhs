import { db } from "@/lib/db";
import { messageStatus, teamCopyAddress } from "@/lib/booking/create-reservation";
import { getNotificationProvider } from "@/lib/notifications/provider";
import { renderTemplate, TEMPLATE_LABELS, type TemplateKey } from "@/lib/notifications/templates";

/** Templates that make sense as a one-off email to a guest, in the order the
 * picker shows them. (Every TemplateKey renders, but each is guest-facing.) */
export const MANUAL_EMAIL_TEMPLATES = Object.keys(TEMPLATE_LABELS) as TemplateKey[];

export type ManualEmailResult =
  | { ok: true; subject: string }
  | { ok: false; status: 404 | 503 | 502; error: string };

/**
 * Sends one booking template to an address the team picks (the booking's own
 * email, or anything typed in). The team is BCC'd like every other guest
 * email, and the send is logged on the booking's message history.
 */
export async function sendManualBookingEmail(args: {
  reservationId: string;
  to: string;
  templateKey: TemplateKey;
}): Promise<ManualEmailResult> {
  const reservation = await db.reservation.findUnique({
    where: { id: args.reservationId },
    include: {
      property: {
        select: {
          name: true,
          locationArea: true,
          city: true,
          addressLine: true,
          images: { orderBy: { sortOrder: "asc" }, take: 1 },
        },
      },
      reservationGuests: { where: { isPrimary: true } },
      payments: true,
    },
  });
  if (!reservation) return { ok: false, status: 404, error: "That booking no longer exists." };

  const rendered = renderTemplate(args.templateKey, {
    guestName: reservation.reservationGuests[0]?.name ?? "Guest",
    propertyName: reservation.property.name,
    checkIn: reservation.checkIn,
    checkOut: reservation.checkOut,
    bookingCode: reservation.code,
    total: Number(reservation.total),
    address: reservation.property.addressLine,
    nights: reservation.nights,
    adults: reservation.adults,
    children: reservation.children,
    locationArea: reservation.property.locationArea,
    city: reservation.property.city,
    propertyImageUrl: reservation.property.images[0]?.url,
    paymentMethod: reservation.payments[0]?.method,
  });

  const result = await getNotificationProvider().send({
    channel: "EMAIL",
    to: args.to,
    bcc: teamCopyAddress(args.to),
    subject: rendered.subject,
    body: rendered.body,
    html: rendered.html,
    templateKey: args.templateKey,
  });

  // Nothing was delivered, so don't leave a "sent" record behind.
  if (result.status === "LOGGED") {
    return {
      ok: false,
      status: 503,
      error: "Email isn't configured on the server (set SMTP_* or RESEND_*), so nothing was sent.",
    };
  }

  await db.message.create({
    data: {
      reservationId: reservation.id,
      channel: "EMAIL",
      direction: "OUTBOUND",
      templateKey: args.templateKey,
      subject: rendered.subject,
      body: rendered.body,
      status: messageStatus(result),
      sentAt: new Date(),
    },
  });

  if (result.status === "FAILED") {
    return { ok: false, status: 502, error: `The email couldn't be sent: ${result.error ?? "unknown error"}` };
  }
  return { ok: true, subject: rendered.subject };
}
