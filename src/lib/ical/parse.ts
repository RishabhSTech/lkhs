import { addDays } from "@/lib/dates";

export type CalendarEvent = {
  uid: string | null;
  summary: string | null;
  /** First night, UTC midnight. */
  start: Date;
  /** Check-out day (the iCal DTEND of an all-day event), UTC midnight. */
  end: Date;
};

/** "20261223" or "20261223T140000Z" -> UTC midnight of that calendar day. */
function parseIcsDate(value: string): Date | null {
  const match = value.trim().match(/^(\d{4})(\d{2})(\d{2})/);
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Reads the VEVENTs out of an OTA calendar export (Booking.com, Airbnb,
 * Agoda). Only what the importer needs: dates, UID and summary. Lines folded
 * per RFC 5545 (a continuation line starts with a space or tab) are joined
 * first.
 */
export function parseIcsEvents(text: string): CalendarEvent[] {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");

  const events: CalendarEvent[] = [];
  let current: Record<string, string> | null = null;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (current) {
        const start = current.DTSTART ? parseIcsDate(current.DTSTART) : null;
        let end = current.DTEND ? parseIcsDate(current.DTEND) : null;
        if (start) {
          if (!end || end <= start) end = addDays(start, 1);
          events.push({ uid: current.UID ?? null, summary: current.SUMMARY ?? null, start, end });
        }
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    // "DTSTART;VALUE=DATE" -> "DTSTART"
    const name = line.slice(0, colon).split(";")[0].toUpperCase();
    current[name] = line.slice(colon + 1);
  }

  return events;
}

/**
 * The check-out day of the stay that arrives on `arrival`, if the calendar
 * shows exactly one answer. Two events starting that day with different ends
 * is ambiguous, so it returns null rather than guess.
 */
export function checkOutForArrival(events: CalendarEvent[], arrival: Date): Date | null {
  const ends = new Set(
    events.filter((e) => e.start.getTime() === arrival.getTime()).map((e) => e.end.getTime()),
  );
  if (ends.size !== 1) return null;
  return new Date([...ends][0]);
}
