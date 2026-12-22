import { describe, expect, it } from "vitest";
import { parseISODate } from "@/lib/dates";
import { checkOutForArrival, parseIcsEvents } from "./parse";

const BOOKING_COM_EXPORT = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//admin.booking.com//EN",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261223",
  "DTEND;VALUE=DATE:20261225",
  "UID:abc123@booking.com",
  "SUMMARY:CLOSED - Not available",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261231",
  "DTEND;VALUE=DATE:20270101",
  "UID:def456@",
  " booking.com",
  "SUMMARY:CLOSED - Not available",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("parseIcsEvents", () => {
  it("reads all-day events with their check-out day", () => {
    const events = parseIcsEvents(BOOKING_COM_EXPORT);
    expect(events).toHaveLength(2);
    expect(events[0].start).toEqual(parseISODate("2026-12-23"));
    expect(events[0].end).toEqual(parseISODate("2026-12-25"));
    expect(events[0].summary).toBe("CLOSED - Not available");
  });

  it("joins folded lines", () => {
    expect(parseIcsEvents(BOOKING_COM_EXPORT)[1].uid).toBe("def456@booking.com");
  });

  it("treats a missing DTEND as a one-night event", () => {
    const events = parseIcsEvents("BEGIN:VEVENT\nDTSTART:20270105\nEND:VEVENT");
    expect(events[0].end).toEqual(parseISODate("2027-01-06"));
  });

  it("skips events without a readable start date", () => {
    expect(parseIcsEvents("BEGIN:VEVENT\nSUMMARY:no dates\nEND:VEVENT")).toEqual([]);
  });
});

describe("checkOutForArrival", () => {
  const events = parseIcsEvents(BOOKING_COM_EXPORT);

  it("finds the check-out for an arrival day", () => {
    expect(checkOutForArrival(events, parseISODate("2026-12-23"))).toEqual(parseISODate("2026-12-25"));
  });

  it("returns null when no stay starts that day", () => {
    expect(checkOutForArrival(events, parseISODate("2026-12-24"))).toBeNull();
  });

  it("returns null when two stays start that day with different ends", () => {
    const twice = [...events, { ...events[0], end: parseISODate("2026-12-27") }];
    expect(checkOutForArrival(twice, parseISODate("2026-12-23"))).toBeNull();
  });
});
