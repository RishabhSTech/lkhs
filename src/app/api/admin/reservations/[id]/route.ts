import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { guardApi, inScope, outOfScope } from "@/lib/auth/guards";
import { BOOKING_WRITE_ROLES } from "@/lib/auth/roles";
import {
  updateReservation,
  GuestConflictError,
  InventoryConflictError,
} from "@/lib/booking/create-reservation";

const schema = z.object({
  propertyId: z.string().min(1),
  unitId: z.string().min(1),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1).max(16),
  children: z.number().int().min(0).max(16),
  name: z.string().min(2, "Enter the guest name."),
  email: z.string().email("Enter a valid email address.").optional().or(z.literal("")),
  phone: z.string().min(8, "Enter a valid phone number.").optional().or(z.literal("")),
  source: z.enum(["DIRECT", "AIRBNB", "BOOKING_COM", "AGODA", "OTHER"]),
  grossRevenue: z.number().nonnegative(),
  platformFee: z.number().nonnegative(),
  hostTax: z.number().nonnegative(),
  otherCharges: z.number().nonnegative(),
  advancePaid: z.number().nonnegative().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the booking details." }, { status: 400 });
  }
  const data = parsed.data;
  if (data.grossRevenue < data.platformFee + data.hostTax + data.otherCharges) {
    return NextResponse.json({ error: "Deductions cannot be greater than the booking amount." }, { status: 400 });
  }
  if (data.advancePaid !== undefined && data.advancePaid > data.grossRevenue) {
    return NextResponse.json({ error: "The advance can't be more than the booking amount." }, { status: 400 });
  }

  const auth = await guardApi(BOOKING_WRITE_ROLES, "You don't have permission to edit bookings.");
  if ("error" in auth) return auth.error;
  const { user, scope } = auth;
  if (scope) {
    const current = await db.reservation.findUnique({ where: { id }, select: { propertyId: true } });
    if (!current) return NextResponse.json({ error: "That booking no longer exists." }, { status: 404 });
    if (!inScope(scope, current.propertyId, data.propertyId)) return outOfScope();
  }
  try {
    const reservation = await updateReservation({
      reservationId: id,
      propertyId: data.propertyId,
      unitId: data.unitId,
      checkIn: new Date(`${data.checkIn}T00:00:00.000Z`),
      checkOut: new Date(`${data.checkOut}T00:00:00.000Z`),
      adults: data.adults,
      children: data.children,
      guest: { name: data.name, email: data.email || null, phone: data.phone || null },
      source: data.source,
      financials: {
        grossRevenue: data.grossRevenue,
        platformFee: data.platformFee,
        hostTax: data.hostTax,
        otherCharges: data.otherCharges,
      },
    });
    if (data.advancePaid !== undefined) {
      await db.reservation.update({ where: { id: reservation.id }, data: { advancePaid: data.advancePaid } });
    }
    await db.auditLog.create({
      data: {
        userId: user.id,
        userName: user.name,
        action: "RESERVATION_UPDATED",
        entityType: "Reservation",
        entityId: reservation.id,
        reservationId: reservation.id,
        summary: `${reservation.code} updated by ${user.name}`,
      },
    });
    return NextResponse.json({ id: reservation.id });
  } catch (error) {
    if (error instanceof InventoryConflictError) {
      return NextResponse.json({ error: "Those dates are already booked for this unit." }, { status: 409 });
    }
    if (error instanceof GuestConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("Unique constraint")) {
      return NextResponse.json({ error: "That booking could not be updated because a unique record already exists. Try again." }, { status: 409 });
    }
    if (error instanceof Error && (error.message.includes("cannot be edited") || error.message.includes("does not belong"))) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Reservation update failed", error);
    return NextResponse.json({ error: "Could not update that booking." }, { status: 500 });
  }
}

/**
 * Permanently removes a CANCELLED booking. Refuses if money was ever posted
 * against it (Transaction rows are the accounting record) or a review exists.
 * Audit and processed-email rows are kept but detached so history and mailbox
 * de-duplication survive.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await guardApi(BOOKING_WRITE_ROLES, "You don't have permission to delete bookings.");
  if ("error" in auth) return auth.error;
  const { user, scope } = auth;

  const reservation = await db.reservation.findUnique({
    where: { id },
    select: {
      id: true,
      code: true,
      status: true,
      propertyId: true,
      _count: { select: { transactions: true } },
      review: { select: { id: true } },
    },
  });
  if (!reservation) {
    return NextResponse.json({ error: "That booking no longer exists." }, { status: 404 });
  }
  if (!inScope(scope, reservation.propertyId)) return outOfScope();
  if (reservation.status !== "CANCELLED") {
    return NextResponse.json(
      { error: "Only a cancelled booking can be deleted. Cancel it first." },
      { status: 409 },
    );
  }
  if (reservation._count.transactions > 0 || reservation.review) {
    return NextResponse.json(
      {
        error:
          "This booking has finance transactions or a review attached, so it can't be deleted. Remove those first.",
      },
      { status: 409 },
    );
  }

  await db.$transaction([
    db.auditLog.updateMany({ where: { reservationId: id }, data: { reservationId: null } }),
    db.processedEmailMessage.updateMany({ where: { reservationId: id }, data: { reservationId: null } }),
    db.cleaningTask.deleteMany({ where: { reservationId: id } }),
    db.inventoryNight.deleteMany({ where: { reservationId: id } }),
    db.reservation.delete({ where: { id } }),
    db.auditLog.create({
      data: {
        userId: user.id,
        userName: user.name,
        action: "RESERVATION_DELETED",
        entityType: "Reservation",
        entityId: id,
        summary: `${reservation.code} deleted by ${user.name}`,
      },
    }),
  ]);

  return NextResponse.json({ deleted: true });
}
