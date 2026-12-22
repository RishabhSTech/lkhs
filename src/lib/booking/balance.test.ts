import { describe, expect, it } from "vitest";
import { stayBalance } from "./balance";

describe("stayBalance", () => {
  it("leaves nothing to collect for Airbnb and Agoda", () => {
    expect(stayBalance({ source: "AIRBNB", total: 9000, advancePaid: 0 })).toEqual({ paidOnline: true, via: "Airbnb" });
    expect(stayBalance({ source: "AGODA", total: 9000, advancePaid: 0 })).toEqual({ paidOnline: true, via: "Agoda" });
  });

  it("takes the advance off a direct booking's total", () => {
    expect(stayBalance({ source: "DIRECT", total: 12000, advancePaid: 4000 })).toEqual({
      paidOnline: false,
      total: 12000,
      advance: 4000,
      toCollect: 8000,
    });
  });

  it("never asks for a negative amount", () => {
    expect(stayBalance({ source: "OTHER", total: 5000, advancePaid: 6000 })).toMatchObject({ toCollect: 0 });
  });

  it("flags Booking.com, which can be paid online or at the home", () => {
    expect(stayBalance({ source: "BOOKING_COM", total: "7500.50", advancePaid: "0" })).toMatchObject({
      toCollect: 7500.5,
      checkOta: "Booking.com",
    });
  });
});
