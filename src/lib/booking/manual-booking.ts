import type { BookingSource } from "@prisma/client";
import { db } from "@/lib/db";
import { confirmReservation, createReservation } from "@/lib/booking/create-reservation";

export type ManualBookingInput = {
  propertyId: string;
  unitId: string;
  checkIn: Date;
  checkOut: Date;
  adults: number;
  children: number;
  guest: { name: string; email: string | null; phone: string | null };
  source: BookingSource;
  status: "PENDING" | "CONFIRMED";
  grossRevenue: number;
  platformFee: number;
  hostTax: number;
  otherCharges: number;
  /** Money already taken from the guest, e.g. an advance. */
  advancePaid?: number;
  internalNotes?: string;
  notifyGuest: boolean;
};

/**
 * A booking the team adds by hand - from the admin's "Add booking" form or
 * from WhatsApp. Same path for both, so a booking added either way blocks
 * the same nights, posts the same revenue and leaves the same audit trail.
 * Throws InventoryConflictError / GuestConflictError from createReservation.
 */
export async function addManualBooking(
  input: ManualBookingInput,
  actor: { userId: string; userName: string; via?: string },
) {
  const result = await createReservation({
    propertyId: input.propertyId,
    unitId: input.unitId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    adults: input.adults,
    children: input.children,
    guest: input.guest,
    source: input.source,
    userId: null,
    financials: {
      grossRevenue: input.grossRevenue,
      platformFee: input.platformFee,
      hostTax: input.hostTax,
      otherCharges: input.otherCharges,
    },
  });

  const notes = input.internalNotes?.trim();
  const advance = input.advancePaid && input.advancePaid > 0 ? input.advancePaid : 0;
  if (notes || advance) {
    await db.reservation.update({
      where: { id: result.reservation.id },
      data: { ...(notes ? { internalNotes: notes } : {}), ...(advance ? { advancePaid: advance } : {}) },
    });
  }

  if (input.status === "CONFIRMED") {
    await confirmReservation(result.reservation.id, { notifyGuest: input.notifyGuest });
  }

  await db.auditLog.create({
    data: {
      userId: actor.userId,
      userName: actor.userName,
      action: input.status === "CONFIRMED" ? "RESERVATION_CONFIRMED" : "RESERVATION_CREATED",
      entityType: "Reservation",
      entityId: result.reservation.id,
      reservationId: result.reservation.id,
      summary: `${result.reservation.code} added manually for ${input.guest.name}${actor.via ? ` (${actor.via})` : ""}`,
    },
  });

  return { id: result.reservation.id, code: result.reservation.code, reservation: result.reservation };
}
