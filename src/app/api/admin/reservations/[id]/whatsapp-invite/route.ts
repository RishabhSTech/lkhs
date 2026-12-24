import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guardApi, inScope, outOfScope } from "@/lib/auth/guards";
import { BOOKING_WRITE_ROLES } from "@/lib/auth/roles";
import { getWhatsAppDisplayNumber } from "@/lib/whatsapp/client";
import { guestInviteText, whatsappStartLink } from "@/lib/whatsapp/guest-link";

/**
 * The invite the host pastes into the Airbnb or Booking.com chat: a link that
 * opens WhatsApp to the Lime Kraft Stays number with the booking code typed in.
 * Sends nothing itself.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await guardApi(BOOKING_WRITE_ROLES, "You don't have permission to manage bookings.");
  if ("error" in auth) return auth.error;

  const reservation = await db.reservation.findUnique({
    where: { id },
    select: { code: true, propertyId: true, guest: { select: { name: true } } },
  });
  if (!reservation) return NextResponse.json({ error: "That booking no longer exists." }, { status: 404 });
  if (!inScope(auth.scope, reservation.propertyId)) return outOfScope();

  const number = await getWhatsAppDisplayNumber();
  if (!number) return NextResponse.json({ error: "Couldn't read the WhatsApp number from Meta. Try again in a minute." }, { status: 502 });

  const link = whatsappStartLink(number, reservation.code);
  return NextResponse.json({ link, text: guestInviteText({ guestName: reservation.guest.name, link }) });
}
