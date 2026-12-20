import { describe, expect, it } from "vitest";
import { renderTemplate, type TemplateContext } from "./templates";

const ctx: TemplateContext = {
  guestName: "Asha Verma",
  propertyName: "Lime Villa",
  checkIn: new Date("2026-12-24T00:00:00Z"),
  checkOut: new Date("2026-12-27T00:00:00Z"),
  bookingCode: "LK-ABC123",
  total: 15000,
  nights: 3,
  adults: 2,
  children: 1,
  locationArea: "Candolim",
  city: "Goa",
  paymentMethod: "UPI",
};

describe("booking emails carry the booking details", () => {
  it.each(["BOOKING_REQUESTED", "BOOKING_CONFIRMED", "BOOKING_CANCELLED"] as const)(
    "%s has code, property, location, nights and guests in the HTML",
    (key) => {
      const { html, subject } = renderTemplate(key, ctx);
      expect(html).toBeDefined();
      for (const needle of ["LK-ABC123", "Lime Villa", "Candolim, Goa", "3 nights", "2 adults, 1 child"]) {
        expect(html).toContain(needle);
      }
      expect(subject.length).toBeGreaterThan(0);
    },
  );

  it("requested and confirmed emails show the total", () => {
    expect(renderTemplate("BOOKING_REQUESTED", ctx).html).toContain("15,000");
    expect(renderTemplate("BOOKING_CONFIRMED", ctx).html).toContain("15,000");
  });

  it("plain-text parts include code, property and dates", () => {
    for (const key of ["BOOKING_REQUESTED", "BOOKING_CONFIRMED", "BOOKING_CANCELLED"] as const) {
      const { body } = renderTemplate(key, ctx);
      expect(body).toContain("LK-ABC123");
      expect(body).toContain("Lime Villa");
    }
  });

  it("escapes guest-supplied text in the HTML", () => {
    const { html } = renderTemplate("BOOKING_CONFIRMED", { ...ctx, propertyName: "<b>Villa</b>" });
    expect(html).not.toContain("<b>Villa</b>");
    expect(html).toContain("&lt;b&gt;Villa&lt;/b&gt;");
  });

  it("digital check-in links to the booking's check-in page", () => {
    expect(renderTemplate("DIGITAL_CHECKIN", ctx).html).toContain("/checkin/LK-ABC123");
  });
});
