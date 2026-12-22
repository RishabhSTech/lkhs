import { addDays, parseISODate, toISODate } from "@/lib/dates";
import type { ExtractedBookingInfo } from "@/lib/mailbox/extract-booking-info";

/**
 * Booking.com's reservation emails ("New booking!", "Modified booking!",
 * "Canceled booking!") carry only the reservation number, the arrival date
 * and the property. Guest name, check-out and price are left for the
 * extranet. The subject is the reliable part:
 *   "Booking.com - New booking! (6874673040, Wednesday, December 23, 2026)"
 *   "New last-minute booking (6722113143, Friday, 27 November 2026)"
 */

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

export type BookingComSubjectFacts = { reservationNumber: string | null; arrival: string | null };

export function parseBookingComSubject(subject: string): BookingComSubjectFacts {
  const inParens = subject.match(/\((\d{6,}),\s*([^)]*)\)/);
  if (!inParens) return { reservationNumber: null, arrival: null };
  return { reservationNumber: inParens[1], arrival: parseLongDate(inParens[2]) };
}

/** "Wednesday, December 23, 2026" or "Friday, 27 November 2026" -> "2026-12-23". */
function parseLongDate(text: string): string | null {
  const words = text.toLowerCase().replace(/,/g, " ").split(/\s+/).filter(Boolean);
  const monthIndex = words.findIndex((w) => MONTHS.includes(w));
  if (monthIndex === -1) return null;
  const month = MONTHS.indexOf(words[monthIndex]) + 1;
  const numbers = words.filter((w) => /^\d+$/.test(w)).map(Number);
  const year = numbers.find((n) => n >= 2000);
  const day = numbers.find((n) => n >= 1 && n <= 31);
  if (!year || !day) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return toISODate(date);
}

/**
 * Fills what Booking.com's email leaves out, from its subject. When the
 * check-out is missing on a new or changed booking, the stay is held from
 * the arrival night only and marked `checkOutPending`, so the Booking.com
 * calendar import (src/lib/channels/ical-sync.ts) can set the real check-out.
 */
export function fillBookingComGaps(
  extraction: ExtractedBookingInfo,
  subject: string,
): { extraction: ExtractedBookingInfo; checkOutPending: boolean } {
  const facts = parseBookingComSubject(subject);
  const filled: ExtractedBookingInfo = {
    ...extraction,
    externalReservationId: extraction.externalReservationId ?? facts.reservationNumber,
    checkIn: extraction.checkIn ?? facts.arrival,
  };

  const isNewOrChanged =
    filled.classification === "BOOKING_CONFIRMED" || filled.classification === "BOOKING_MODIFIED";
  if (!isNewOrChanged || !filled.checkIn || filled.checkOut) {
    return { extraction: filled, checkOutPending: false };
  }

  let checkIn: Date;
  try {
    checkIn = parseISODate(filled.checkIn);
    if (Number.isNaN(checkIn.getTime())) throw new Error("bad date");
  } catch {
    return { extraction: filled, checkOutPending: false };
  }
  return {
    extraction: { ...filled, checkOut: toISODate(addDays(checkIn, 1)) },
    checkOutPending: true,
  };
}
