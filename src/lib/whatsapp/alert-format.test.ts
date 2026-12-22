import { describe, expect, it } from "vitest";
import { formatAlertForWhatsApp, whatsappAlertTypes } from "./alert-format";
import { formatDailyDigest, shortHomeName } from "./digest-format";

describe("whatsappAlertTypes", () => {
  it("defaults to booking alerts and sync warnings", () => {
    expect([...whatsappAlertTypes(undefined)]).toEqual(["NEW_BOOKING", "OTA_SYNC_FAILED"]);
  });
  it("can be set from the environment", () => {
    expect([...whatsappAlertTypes(" new_booking , OTA_MESSAGE ")]).toEqual(["NEW_BOOKING", "OTA_MESSAGE"]);
  });
});

describe("formatAlertForWhatsApp", () => {
  it("keeps the details that have values and adds the link", () => {
    const text = formatAlertForWhatsApp({
      title: "New booking confirmed",
      body: "Asha booked Milano · LK-2026ABC123",
      details: ["", "Dates: 24 Dec 2026 → 26 Dec 2026 (2 nights)", "Email: -", "Phone: 9876543210"],
      absoluteLink: "https://www.limekraftstays.com/admin/reservations?code=LK-2026ABC123",
    });
    expect(text).toBe(
      [
        "*New booking confirmed*",
        "Asha booked Milano · LK-2026ABC123",
        "",
        "Dates: 24 Dec 2026 → 26 Dec 2026 (2 nights)",
        "Phone: 9876543210",
        "",
        "https://www.limekraftstays.com/admin/reservations?code=LK-2026ABC123",
      ].join("\n"),
    );
  });
});

describe("daily plan", () => {
  it("shortens listing titles to the home's name", () => {
    expect(shortHomeName("The Gather Villa | 3BHK | w Private Terrace")).toBe("The Gather Villa");
    expect(shortHomeName("LKS · Wow Villa 4BHK | Luxe Stay w/ Water Feature")).toBe("Wow Villa 4BHK");
    expect(shortHomeName("Milano by LKS | Elegant 3BHK Retreat with Balcony")).toBe("Milano by LKS");
  });

  it("lists today's moves and the week's booked nights", () => {
    const text = formatDailyDigest({
      today: "2026-12-23",
      checkIns: [{ home: "The Gather Villa", guest: "Raahil", code: "LK-2026BDC7", source: "Booking.com", nights: 1, idsMissing: 2 }],
      checkOuts: [],
      bookedNights: [
        { home: "The Gather Villa", nights: ["2026-12-23", "2026-12-25"] },
        { home: "Milano by LKS", nights: [] },
      ],
    });
    expect(text).toContain("*Lime Kraft plan for Wed 23 Dec*");
    expect(text).toContain("- The Gather Villa: Raahil (LK-2026BDC7, Booking.com), 1 night, ID missing for 2");
    expect(text).toContain("No check-outs today.");
    expect(text).toContain("- The Gather Villa: 23 Dec, 25 Dec");
    expect(text).toContain("- Milano by LKS: all free");
  });
});
