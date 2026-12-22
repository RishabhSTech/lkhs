import type { BookingSource } from "@prisma/client";

type Money = number | { toString(): string };
const num = (v: Money) => (typeof v === "number" ? v : Number(v.toString()));

/** Sites that take the guest's money themselves, so there's nothing to collect at the home. */
const PAID_ONLINE: Partial<Record<BookingSource, string>> = {
  AIRBNB: "Airbnb",
  AGODA: "Agoda",
};

export type StayBalance =
  | { paidOnline: true; via: string }
  | {
      paidOnline: false;
      total: number;
      advance: number;
      toCollect: number;
      /** Booking.com guests sometimes pay online and sometimes at the home. */
      checkOta?: string;
    };

/**
 * What the team has in hand and what's left to take from the guest for one
 * stay. Airbnb and Agoda collect from the guest themselves; direct, other
 * and Booking.com bookings are paid to us, less any advance already taken.
 */
export function stayBalance(r: { source: BookingSource; total: Money; advancePaid: Money }): StayBalance {
  const via = PAID_ONLINE[r.source];
  if (via) return { paidOnline: true, via };
  const total = Math.max(0, num(r.total));
  const advance = Math.max(0, num(r.advancePaid));
  return {
    paidOnline: false,
    total,
    advance,
    toCollect: Math.max(0, Math.round((total - advance) * 100) / 100),
    ...(r.source === "BOOKING_COM" ? { checkOta: "Booking.com" } : {}),
  };
}
