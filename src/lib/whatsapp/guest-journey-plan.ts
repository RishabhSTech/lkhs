import { addDays, parseISODate, toISODate } from "@/lib/dates";
import type { JourneyStep } from "@/lib/whatsapp/guest-copy";

/** India time as a date and an hour, from a moment. */
export function indiaClock(now: Date): { day: string; hour: number } {
  const shifted = new Date(now.getTime() + 330 * 60_000);
  return { day: shifted.toISOString().slice(0, 10), hour: shifted.getUTCHours() };
}

/** Minutes past midnight in India time. */
function indiaMinutes(now: Date): number {
  const shifted = new Date(now.getTime() + 330 * 60_000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/** A home's check-out time ("11:00 am", "10 AM") as minutes past midnight; 10 AM when it can't be read. */
export function checkoutMinutes(value: string | null | undefined): number {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\s*$/i.exec(value ?? "");
  if (!m) return 10 * 60;
  const h = Number(m[1]) % 12 + (m[3].toLowerCase() === "p" ? 12 : 0);
  return h * 60 + Number(m[2] ?? 0);
}

/** Guests hear from us between 9 AM and 9 PM India time, apart from a new booking's confirmation and check-in details. */
export const QUIET_BEFORE = 9;
export const QUIET_FROM = 21;

/**
 * Which automatic message, if any, a booking is due for right now:
 * - the booking confirmation as soon as the booking has a guest number, at
 *   any hour, up to and including arrival day, so a late or same-day booking
 *   still hears back straight away;
 * - check-in details from 10 AM on arrival day, and for a booking made that
 *   evening also after 9 PM, so a guest arriving tonight isn't left without them;
 * - the settled-in menu from 4 PM on arrival day, or any day of the stay
 *   for a guest whose number arrived after check-in (daytime only);
 * - the check-out reminder from 7 PM the day before check-out (daytime only);
 *   one that missed that evening, say a booking made after 9 PM for one night,
 *   goes on check-out morning from 9 AM until the home's check-out time
 *   (with "today" wording, see CHECKOUT_TODAY_TEMPLATE).
 * Nothing else goes out on check-out day. Steps already sent are left out by the caller.
 */
export function dueSteps(args: { checkIn: string; checkOut: string; now: Date; checkoutBy?: string | null }): JourneyStep[] {
  const { day, hour } = indiaClock(args.now);
  if (day === args.checkOut) {
    const minutes = indiaMinutes(args.now);
    const daytime = hour >= QUIET_BEFORE && hour < QUIET_FROM;
    return daytime && minutes < checkoutMinutes(args.checkoutBy) ? ["CHECKOUT_REMINDER"] : [];
  }
  if (day > args.checkOut) return [];
  const steps: JourneyStep[] = [];
  const eveBeforeCheckout = toISODate(addDays(parseISODate(args.checkOut), -1));
  const daytime = hour >= QUIET_BEFORE && hour < QUIET_FROM;

  if (day <= args.checkIn) steps.push("BOOKING_CONFIRMED");
  if (day === args.checkIn && hour >= 10) steps.push("CHECKIN_DETAILS");
  if (!daytime) return steps;
  const staying = day >= args.checkIn;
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
  /** How to get in, e.g. "Self check-in. Collect the key from the guard." */
  checkInSteps?: string | null;
  /** The older one-line Wi-Fi note, used when no Wi-Fi name is saved. */
  wifi?: string | null;
  wifiName?: string | null;
  wifiPassword?: string | null;
  houseCode?: string | null;
  hostContact?: string | null;
  goodToKnow?: string | null;
};

/** The highest {{n}} in a template's body, i.e. how many blanks it takes. */
export function countTemplateBlanks(body: string | null | undefined): number {
  let max = 0;
  for (const m of (body ?? "").matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
  return max;
}

const AT_CHECK_IN = "Shared by your host at check-in";

/**
 * The blanks of each journey template, in order. The check-in template has
 * two versions: the first one submitted (6 blanks, one Wi-Fi line) and the
 * fuller one with check-in steps, hosts, Wi-Fi name and password, house
 * code and a line for the home (10 blanks); pass how many blanks the live template takes so the
 * values land in the right places.
 */
export function journeyParams(step: JourneyStep, i: JourneyInputs, blanks?: number): string[] {
  const host = i.hostContact || "The Lime Kraft Stays team, right here on this number";
  const goodToKnow =
    i.goodToKnow || `Check-out is by ${i.checkout}. Please make yourself at home, and let us know if you need anything at all.`;
  switch (step) {
    case "BOOKING_CONFIRMED":
      return [i.name, i.home, i.arrives, i.leaves, String(i.guests), i.code, i.checkout];
    case "CHECKIN_DETAILS": {
      if (blanks === 6) {
        const wifi =
          i.wifi ||
          (i.wifiName ? `${i.wifiName}${i.wifiPassword ? `, password ${i.wifiPassword}` : ""}` : AT_CHECK_IN);
        return [i.home, i.name, i.location || i.mapLink, wifi, host, i.houseCode ? `House code: ${i.houseCode}. ${goodToKnow}` : goodToKnow];
      }
      return [
        i.name,
        i.home,
        i.checkout,
        i.location || i.mapLink,
        i.checkInSteps || "Your host will meet you and help you settle in.",
        // The labels sit in the values: Meta reads "House code:" and "Password:" in a
        // template's own words as a sign-in code message and won't take it as Utility.
        `*House code:* ${i.houseCode || "Shared by your host when you arrive"}`,
        host,
        i.wifiName || i.wifi || AT_CHECK_IN,
        `Password: ${i.wifiPassword || (!i.wifiName && i.wifi ? "Included in the Wi-Fi details above" : AT_CHECK_IN)}`,
        i.goodToKnow || "Have a question about the home? Just ask, we're happy to help.",
      ];
    }
    case "SETTLED_IN":
      return [i.name, i.home];
    case "CHECKOUT_REMINDER":
      return [i.name, i.home, i.checkout];
  }
}
