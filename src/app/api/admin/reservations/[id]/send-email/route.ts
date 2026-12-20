import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { guardApi, inScope, outOfScope } from "@/lib/auth/guards";
import { BOOKING_WRITE_ROLES } from "@/lib/auth/roles";
import { MANUAL_EMAIL_TEMPLATES, sendManualBookingEmail } from "@/lib/notifications/manual-email";
import type { TemplateKey } from "@/lib/notifications/templates";

const schema = z.object({
  to: z.string().trim().email("Enter a valid email address."),
  templateKey: z.string().refine((k): k is TemplateKey => (MANUAL_EMAIL_TEMPLATES as string[]).includes(k), {
    message: "Pick an email template.",
  }),
});

/** Team-triggered one-off email for a booking: pick a template and a recipient
 * (defaults to the booking's guest email) and send it now. */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/admin/reservations/[id]/send-email">,
) {
  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "Reservation id is required." }, { status: 400 });
  }
  const auth = await guardApi(BOOKING_WRITE_ROLES, "You don't have permission to email guests.");
  if ("error" in auth) return auth.error;
  const { user, scope } = auth;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }

  const reservation = await db.reservation.findUnique({
    where: { id },
    select: { id: true, code: true, propertyId: true },
  });
  if (!reservation) {
    return NextResponse.json({ error: "That booking no longer exists." }, { status: 404 });
  }
  if (!inScope(scope, reservation.propertyId)) return outOfScope();

  const { to, templateKey } = parsed.data;
  const result = await sendManualBookingEmail({
    reservationId: reservation.id,
    to,
    templateKey: templateKey as TemplateKey,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  await db.auditLog.create({
    data: {
      userId: user.id,
      userName: user.name,
      action: "RESERVATION_EMAILED",
      entityType: "Reservation",
      entityId: reservation.id,
      reservationId: reservation.id,
      summary: `${reservation.code}: "${result.subject}" emailed to ${to} by ${user.name}`,
    },
  });

  return NextResponse.json({ sent: true });
}
