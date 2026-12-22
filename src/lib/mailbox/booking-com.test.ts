import { describe, expect, it } from "vitest";
import { fillBookingComGaps, parseBookingComSubject } from "./booking-com";
import type { ExtractedBookingInfo } from "./extract-booking-info";

function extraction(overrides: Partial<ExtractedBookingInfo> = {}): ExtractedBookingInfo {
  return {
    classification: "BOOKING_CONFIRMED",
    guestName: null,
    guestEmail: null,
    guestPhone: null,
    checkIn: null,
    checkOut: null,
    guestsCount: null,
    propertyHint: "LKS Gather Villa 3BHK w Private Terrace",
    externalReservationId: null,
    amountTotal: null,
    currency: null,
    messageBody: "New booking.",
    confidence: 0.65,
    ...overrides,
  };
}

describe("parseBookingComSubject", () => {
  it("reads the US-style subject", () => {
    expect(parseBookingComSubject("Booking.com - New booking! (6874673040, Wednesday, December 23, 2026)")).toEqual({
      reservationNumber: "6874673040",
      arrival: "2026-12-23",
    });
  });

  it("reads the day-first subject", () => {
    expect(parseBookingComSubject("New last-minute booking (6722113143, Friday, 27 November 2026)")).toEqual({
      reservationNumber: "6722113143",
      arrival: "2026-11-27",
    });
  });

  it("returns nothing for other subjects", () => {
    expect(parseBookingComSubject("We received this message from a guest")).toEqual({
      reservationNumber: null,
      arrival: null,
    });
  });
});

describe("fillBookingComGaps", () => {
  const subject = "Booking.com - New booking! (6874673040, Wednesday, December 23, 2026)";

  it("holds the arrival night and marks the check-out as pending", () => {
    const { extraction: filled, checkOutPending } = fillBookingComGaps(extraction(), subject);
    expect(filled.externalReservationId).toBe("6874673040");
    expect(filled.checkIn).toBe("2026-12-23");
    expect(filled.checkOut).toBe("2026-12-24");
    expect(checkOutPending).toBe(true);
  });

  it("keeps dates the email did state", () => {
    const { extraction: filled, checkOutPending } = fillBookingComGaps(
      extraction({ checkIn: "2026-12-23", checkOut: "2026-12-26" }),
      subject,
    );
    expect(filled.checkOut).toBe("2026-12-26");
    expect(checkOutPending).toBe(false);
  });

  it("only adds the reservation number to a cancellation", () => {
    const { extraction: filled, checkOutPending } = fillBookingComGaps(
      extraction({ classification: "BOOKING_CANCELLED" }),
      "Booking.com - Canceled booking! (6931952954, Sunday, November 15, 2026)",
    );
    expect(filled.externalReservationId).toBe("6931952954");
    expect(filled.checkOut).toBeNull();
    expect(checkOutPending).toBe(false);
  });
});
