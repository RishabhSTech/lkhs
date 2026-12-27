import { NextResponse, after } from "next/server";
import { runGuestJourney } from "@/lib/whatsapp/guest-journey";
import { z } from "zod";
import { db } from "@/lib/db";
import { guardApi, inScope, outOfScope } from "@/lib/auth/guards";
import { BOOKING_WRITE_ROLES } from "@/lib/auth/roles";
import { GuestConflictError, InventoryConflictError } from "@/lib/booking/create-reservation";
import { addManualBooking } from "@/lib/booking/manual-booking";

const schema = z.object({
  propertyId: z.string().min(1),
  unitId: z.string().min(1),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1).max(16),
  children: z.number().int().min(0).max(16).default(0),
  name: z.string().min(2, "Enter the guest name."),
  email: z.string().email("Enter a valid email address.").optional().or(z.literal("")),
  phone: z.string().min(8, "Enter a valid phone number.").optional().or(z.literal("")),
  source: z.enum(["DIRECT", "AIRBNB", "BOOKING_COM", "AGODA", "OTHER"]).default("DIRECT"),
  status: z.enum(["PENDING", "CONFIRMED"]).default("CONFIRMED"),
  grossRevenue: z.number().nonnegative(),
  platformFee: z.number().nonnegative().default(0),
  hostTax: z.number().nonnegative().default(0),
  otherCharges: z.number().nonnegative().default(0),
  advancePaid: z.number().nonnegative().default(0),
  internalNotes: z.string().max(2000).optional(),
  notifyGuest: z.boolean().default(true),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Check the booking details." },
      { status: 400 },
    );
  }

  const auth = await guardApi(BOOKING_WRITE_ROLES, "You don't have permission to add bookings.");
  if ("error" in auth) return auth.error;
  const { user, scope } = auth;
  const data = parsed.data;
  if (!inScope(scope, data.propertyId)) return outOfScope();
  const checkIn = new Date(`${data.checkIn}T00:00:00.000Z`);
  const checkOut = new Date(`${data.checkOut}T00:00:00.000Z`);

  if (checkOut <= checkIn) {
    return NextResponse.json({ error: "Check-out needs to be after check-in." }, { status: 400 });
  }
  if (data.grossRevenue < data.platformFee + data.hostTax + data.otherCharges) {
    return NextResponse.json({ error: "Deductions cannot be greater than the booking amount." }, { status: 400 });
  }
  if (data.advancePaid > data.grossRevenue) {
    return NextResponse.json({ error: "The advance can't be more than the booking amount." }, { status: 400 });
  }

  const unit = await db.unit.findFirst({
    where: { id: data.unitId, propertyId: data.propertyId },
    select: { id: true },
  });
  if (!unit) {
    return NextResponse.json({ error: "That unit does not belong to the selected property." }, { status: 400 });
  }

  try {
    const result = await addManualBooking(
      {
        propertyId: data.propertyId,
        unitId: data.unitId,
        checkIn,
        checkOut,
        adults: data.adults,
        children: data.children,
        guest: {
          name: data.name,
          email: data.email || null,
          phone: data.phone || null,
        },
        source: data.source,
        status: data.status,
        grossRevenue: data.grossRevenue,
        platformFee: data.platformFee,
        hostTax: data.hostTax,
        otherCharges: data.otherCharges,
        advancePaid: data.advancePaid,
        internalNotes: data.internalNotes,
        notifyGuest: data.notifyGuest,
      },
      { userId: user.id, userName: user.name },
    );

    if (data.phone) {
      // A guest number on a booking: their WhatsApp messages go now, not at the worker's next check.
      const reservationId = result.id;
      after(() => runGuestJourney(new Date(), { reservationId }).then(() => undefined).catch(() => console.error("[whatsapp] guest journey on save failed")));
    }
    return NextResponse.json({ id: result.id, code: result.code });
  } catch (error) {
    if (error instanceof InventoryConflictError) {
      return NextResponse.json({ error: "Those dates are already booked for this unit." }, { status: 409 });
    }
    if (error instanceof GuestConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("Unique constraint")) {
      return NextResponse.json({ error: "That booking could not be created because a unique record already exists. Try again." }, { status: 409 });
    }
    console.error("Manual booking creation failed", error);
    return NextResponse.json({ error: "Could not create that booking." }, { status: 500 });
  }
}