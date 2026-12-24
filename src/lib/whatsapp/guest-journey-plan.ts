import { addDays, parseISODate, toISODate } from "@/lib/dates";
import type { JourneyStep } from "@/lib/whatsapp/guest-copy";

/** India time as a date and an hour, from a moment. */
export function indiaClock(now: Date): { day: string; hour: number } {
  const shifted = new Date(now.getTime() + 330 * 60_000);
  return { day: shifted.toISOString().slice(0, 10), hour: shifted.getUTCHours() };
}

/** Guests only hear from us between 9 AM and 9 PM India time. */
export const QUIET_BEFORE = 9;
export const QUIET_FROM = 21;

/**
 * Which automatic message, if any, a booking is due for right now:
 * - the booking confirmation any time before arrival day;
 * - check-in details from 10 AM on arrival day;
 * - the settled-in menu from 4 PM on arrival day, or any day of the stay
 *   for a guest whose number arrived after check-in;
 * - the check-out reminder from 7 PM the day before check-out.
 * Steps already sent are left out by the caller.
 */
export function dueSteps(args: { checkIn: string; checkOut: string; now: Date }): JourneyStep[] {
  const { day, hour } = indiaClock(args.now);
  if (hour < QUIET_BEFORE || hour >= QUIET_FROM) return [];
  const steps: JourneyStep[] = [];
  const eveBeforeCheckout = toISODate(addDays(parseISODate(args.checkOut), -1));

  if (day < args.checkIn) steps.push("BOOKING_CONFIRMED");
  if (day === args.checkIn && hour >= 10) steps.push("CHECKIN_DETAILS");
  const staying = day >= args.checkIn && day < args.checkOut;
  if (staying && (day > args.checkIn || hour >= 16) && !(day === eveBeforeCheckout && hour >= 19)) steps.push("SETTLED_IN");
  if (day === eveBeforeCheckout && hour >= 19) steps.push("CHECKOUT_REMINDER");
  return steps;
}

/** Google Maps link for a home, from its pin or else its address. */
export function mapLink(args: { latitude: number | null; longitude: number | null; address: string }): string {
  if (args.latitude != null && args.longitude != null) {
    return `https://maps.google.com/?q=${args.latitude},${args.longitude}`;
  }
  return `https://maps.google.com/?q=${encodeURIComponent(args.address)}`;
}

/** What a journey template's blanks are filled from. Saved pieces may be missing. */
export type JourneyInputs = {
  name: string;
  home: string;
  /** Already written out, e.g. "Sat 27 Dec". */
  arrives: string;
  leaves: string;
  guests: number;
  code: string;
  /** The home's check-out time, e.g. "10 AM". */
  checkout: string;
  /** A map link built from the home's address, used when no location is saved. */
  mapLink: string;
  location?: string | null;
  wifi?: string | null;
  hostContact?: string | null;
  goodToKnow?: string | null;
};

/** The blanks of each journey template, in the order the templates were submitted to Meta. */
export function journeyParams(step: JourneyStep, i: JourneyInputs): string[] {
  switch (step) {
    case "BOOKING_CONFIRMED":
      return [i.name, i.home, i.arrives, i.leaves, String(i.guests), i.code, i.checkout];
    case "CHECKIN_DETAILS":
      return [
        i.home,
        i.name,
        i.location || i.mapLink,
        i.wifi || "Your host will share it with you at check-in",
        i.hostContact || "The Lime Kraft Stays team, right here on this number",
        i.goodToKnow ||
          `Check-out is by ${i.checkout}. Please treat the home as your own, and let us know if you need anything at all.`,
      ];
    case "SETTLED_IN":
      return [i.name, i.home];
    case "CHECKOUT_REMINDER":
      return [i.name, i.home, i.checkout];
  }
}
