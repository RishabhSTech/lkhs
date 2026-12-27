import { describe, expect, it } from "vitest";
import { checkoutMinutes, dueSteps, indiaClock, mapLink } from "@/lib/whatsapp/guest-journey-plan";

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
  it("still welcomes a booking made after 9 PM for the same night", () => {
    // 10:33 PM India time on arrival day.
    expect(dueSteps({ checkIn: "2026-12-26", checkOut: "2026-12-27", now: at("2026-12-26T17:03:00Z") })).toEqual([
      "BOOKING_CONFIRMED",
      "CHECKIN_DETAILS",
    ]);
  });
  it("keeps the settled-in menu and check-out reminder to the daytime", () => {
    expect(dueSteps({ ...stay, now: at("2026-12-27T16:00:00Z") })).toEqual([]);
    expect(dueSteps({ ...stay, now: at("2026-12-27T01:00:00Z") })).toEqual([]);
  });
  it("sends the check-out reminder from 7 PM the day before", () => {
    expect(dueSteps({ ...stay, now: at("2026-12-27T13:00:00Z") })).toEqual(["SETTLED_IN"]);
    expect(dueSteps({ ...stay, now: at("2026-12-27T13:35:00Z") })).toEqual(["CHECKOUT_REMINDER"]);
  });
  it("on check-out day, sends only a missed check-out reminder, from 9 AM until the check-out time", () => {
    const leaving = { ...stay, checkoutBy: "11:00 am" };
    // 8 AM, before quiet hours end.
    expect(dueSteps({ ...leaving, now: at("2026-12-28T02:30:00Z") })).toEqual([]);
    // 9 AM and 10:55 AM.
    expect(dueSteps({ ...leaving, now: at("2026-12-28T03:30:00Z") })).toEqual(["CHECKOUT_REMINDER"]);
    expect(dueSteps({ ...leaving, now: at("2026-12-28T05:25:00Z") })).toEqual(["CHECKOUT_REMINDER"]);
    // 11 AM onwards: the guest has left.
    expect(dueSteps({ ...leaving, now: at("2026-12-28T05:30:00Z") })).toEqual([]);
    expect(dueSteps({ ...leaving, now: at("2026-12-28T18:00:00Z") })).toEqual([]);
    // No check-out time saved: 10 AM.
    expect(dueSteps({ ...stay, now: at("2026-12-28T04:25:00Z") })).toEqual(["CHECKOUT_REMINDER"]);
    expect(dueSteps({ ...stay, now: at("2026-12-28T04:30:00Z") })).toEqual([]);
  });
  it("gives a one-night booking made after 9 PM its check-out reminder the next morning", () => {
    const late = { checkIn: "2026-12-26", checkOut: "2026-12-27", checkoutBy: "11:00 am" };
    // 10:33 PM on arrival day: confirmation and check-in details only.
    expect(dueSteps({ ...late, now: at("2026-12-26T17:03:00Z") })).toEqual(["BOOKING_CONFIRMED", "CHECKIN_DETAILS"]);
    // 9:30 AM on check-out day.
    expect(dueSteps({ ...late, now: at("2026-12-27T04:00:00Z") })).toEqual(["CHECKOUT_REMINDER"]);
  });
  it("sends nothing after check-out day", () => {
    expect(dueSteps({ ...stay, now: at("2026-12-29T04:30:00Z") })).toEqual([]);
  });
});

describe("checkoutMinutes", () => {
  it("reads a home's check-out time", () => {
    expect(checkoutMinutes("11:00 am")).toBe(660);
    expect(checkoutMinutes("10 AM")).toBe(600);
    expect(checkoutMinutes("12:30 pm")).toBe(750);
    expect(checkoutMinutes(null)).toBe(600);
    expect(checkoutMinutes("noon")).toBe(600);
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
