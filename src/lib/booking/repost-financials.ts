import type { Prisma, BookingSource } from "@prisma/client";
import { postBookingFinancials } from "@/lib/booking/create-reservation";

/**
 * Booking money posted automatically (revenue, commission, fees) carries no
 * createdById; anything finance staff entered by hand does and is left alone.
 */
export const AUTO_POSTED = { createdById: null } as const;

/** Rebuilds a booking's auto-posted finance entries from its current amounts. */
export async function repostBookingFinancials(
  tx: Prisma.TransactionClient,
  r: {
    id: string; propertyId: string; source: BookingSource; checkIn: Date; total: Prisma.Decimal;
    platformFee: Prisma.Decimal; hostTax: Prisma.Decimal; otherCharges: Prisma.Decimal; hasCustomFinancials: boolean;
  },
) {
  await tx.transaction.deleteMany({ where: { reservationId: r.id, ...AUTO_POSTED } });
  await postBookingFinancials(tx, {
    propertyId: r.propertyId,
    reservationId: r.id,
    total: Number(r.total),
    source: r.source,
    date: r.checkIn,
    platformFee: Number(r.platformFee),
    hostTax: Number(r.hostTax),
    otherCharges: Number(r.otherCharges),
    hasCustomFinancials: r.hasCustomFinancials,
  });
}
