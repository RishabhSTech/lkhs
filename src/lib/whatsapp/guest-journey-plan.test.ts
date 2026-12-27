import { describe, expect, it } from "vitest";
import { dueSteps, indiaClock, mapLink } from "@/lib/whatsapp/guest-journey-plan";

// India is UTC+5:30, so 04:30 UTC is 10 AM in India.
const at = (isoUtc: string) => new Date(isoUtc);

describe("indiaClock", () => {
  it("reads the India date and hour", () => {
    expect(indiaClock(at("2026-12-24T20:00:00Z"))).toEqual({ day: "2026-12-25", hour: 1 });
  });
});

describe("dueSteps", () => {
  const stay = { checkIn: "2026-12-26", checkOut: "2026-12-28" };
  it("sends the confirmation before arrival day, at any hour", () => {
    expect(dueSteps({ ...stay, now: at("2026-12-24T06:30:00Z") })).toEqual(["BOOKING_CONFIRMED"]);
    expect(dueSteps({ ...stay, now: at("2026-12-24T20:00:00Z") })).toEqual(["BOOKING_CONFIRMED"]);
  });
  it("sends check-in details from 10 AM and the menu from 4 PM on arrival day", () => {
    expect(dueSteps({ ...stay, now: at("2026-12-26T03:30:00Z") })).toEqual(["BOOKING_CONFIRMED"]);
    expect(dueSteps({ ...stay, now: at("2026-12-26T04:30:00Z") })).toEqual(["BOOKING_CONFIRMED", "CHECKIN_DETAILS"]);
    expect(dueSteps({ ...stay, now: at("2026-12-26T10:30:00Z") })).toEqual(["BOOKING_CONFIRMED", "CHECKIN_DETAILS", "SETTLED_IN"]);
  });
  it("keeps the settled-in menu to 9 AM to 10 PM", () => {
    const long = { checkIn: "2026-12-26", checkOut: "2026-12-29" };
    expect(dueSteps({ ...long, now: at("2026-12-27T16:00:00Z") })).toEqual(["SETTLED_IN"]);
    expect(dueSteps({ ...long, now: at("2026-12-27T16:40:00Z") })).toEqual([]);
    expect(dueSteps({ ...long, now: at("2026-12-27T01:00:00Z") })).toEqual([]);
  });
  it("sends the check-out reminder from 10 PM the night before, until midnight", () => {
    expect(dueSteps({ ...stay, now: at("2026-12-27T15:00:00Z") })).toEqual(["SETTLED_IN"]);
    expect(dueSteps({ ...stay, now: at("2026-12-27T16:35:00Z") })).toEqual(["CHECKOUT_REMINDER"]);
    expect(dueSteps({ ...stay, now: at("2026-12-27T18:20:00Z") })).toEqual(["CHECKOUT_REMINDER"]);
  });
  it("gives a one-night booking made at 10:03 PM everything it still needs that night", () => {
    expect(dueSteps({ checkIn: "2026-12-27", checkOut: "2026-12-28", now: at("2026-12-27T16:33:00Z") })).toEqual([
      "BOOKING_CONFIRMED",
      "CHECKIN_DETAILS",
      "CHECKOUT_REMINDER",
    ]);
  });
  it("sends nothing on check-out day", () => {
    expect(dueSteps({ ...stay, now: at("2026-12-28T06:30:00Z") })).toEqual([]);
    expect(dueSteps({ ...stay, now: at("2026-12-28T18:00:00Z") })).toEqual([]);
  });
});

describe("mapLink", () => {
  it("uses the pin, or the address", () => {
    expect(mapLink({ latitude: 22.7, longitude: 75.8, address: "x" })).toBe("https://maps.google.com/?q=22.7,75.8");
    expect(mapLink({ latitude: null, longitude: null, address: "12 MG Road, Indore" })).toBe(
      "https://maps.google.com/?q=12%20MG%20Road%2C%20Indore",
    );
  });
});
